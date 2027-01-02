import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import 'dotenv/config';
import {
  appendLog,
  appendRows,
  appointmentToRow,
  createCalendarEvent,
  createClinicSpreadsheet,
  deleteCalendarEvent,
  doctorToRow,
  ensureClinicSchema,
  ensureFamiliesTab,
  ensurePatientNotesTab,
  ensureTrashTab,
  familyToRow,
  findPrimaryClinicSpreadsheet,
  getSpreadsheetMetadata,
  GoogleApiError,
  listDriveSpreadsheets,
  listGoogleCalendars,
  notificationToRow,
  patientNoteToRow,
  patientToRow,
  readAllClinicData,
  readSheetValues,
  replaceTabRows,
  settingsToRows,
  SHEET_TABS,
  syncCalendarChanges,
  trashToRow,
  updateCalendarEvent,
  userToRow,
  verifyGoogleAccessToken,
  type VerifiedGoogleUser,
} from './googleWorkspace';
import type {
  Appointment,
  AppointmentStatus,
  AppSettings,
  Doctor,
  Family,
  NotificationRecord,
  Patient,
  PatientCategory,
  PatientNote,
  PatientStatus,
  TrashRecord,
  UserRecord,
  UserRole,
} from '../src/types';
import {
  detectPendingAlerts,
  generateNextAppointmentId,
  generateNextDoctorId,
  getLocalDateString,
} from '../src/utils/appointmentLogic';
import {
  findDuplicateOldIdNumber,
  generateNextFamilyId,
  generateNextPatientId,
  generateNextTrashId,
  normalizePhoneText,
} from '../src/utils/patientLogic';

const INITIAL_ADMIN_EMAIL = (
  process.env.INITIAL_ADMIN_EMAIL || 'drbaburandassociates@gmail.com'
).toLowerCase();

interface AuthedRequest extends Request {
  accessToken?: string;
  googleUser?: VerifiedGoogleUser;
}

// Short in-memory token verification cache (keyed by SHA-256 hash; never stores raw token)
const tokenCache = new Map<string, { user: VerifiedGoogleUser; expiresAt: number }>();

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Google authorization token.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty Google authorization token.' });
    return;
  }

  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const cached = tokenCache.get(hash);
  if (cached && cached.expiresAt > Date.now()) {
    req.accessToken = token;
    req.googleUser = cached.user;
    next();
    return;
  }

  try {
    const user = await verifyGoogleAccessToken(token);
    tokenCache.set(hash, { user, expiresAt: Date.now() + 60_000 });
    req.accessToken = token;
    req.googleUser = user;
    next();
  } catch (err) {
    const status = err instanceof GoogleApiError ? err.status : 401;
    res.status(status === 401 ? 401 : 403).json({
      error: 'Google session expired or invalid. Please sign in again.',
    });
  }
}

function getSpreadsheetId(req: Request): string {
  const id = String(
    req.headers['x-spreadsheet-id'] || req.query.spreadsheetId || req.body?.spreadsheetId || ''
  ).trim();
  if (!id || !/^[a-zA-Z0-9_-]{10,}$/.test(id)) {
    throw new GoogleApiError(400, 'Missing or invalid Spreadsheet ID.');
  }
  return id;
}

function resolveUserRole(users: UserRecord[], email: string, ownerEmail: string): UserRole | null {
  const normalized = email.toLowerCase();
  if (
    normalized === INITIAL_ADMIN_EMAIL ||
    (ownerEmail && normalized === ownerEmail.toLowerCase())
  ) {
    return 'Administrator';
  }
  const match = users.find((u) => u.email.toLowerCase() === normalized);
  if (!match) {
    // Allow newly signed-in user if USERS tab has no records yet
    return users.length === 0 ? 'Administrator' : null;
  }
  if (match.status !== 'Active') {
    return null;
  }
  return match.role;
}

function assertRole(role: UserRole | null, allowed: UserRole[]): asserts role is UserRole {
  if (!role) {
    throw new GoogleApiError(
      403,
      'Your Google account is not authorized or is inactive in this clinic.'
    );
  }
  if (!allowed.includes(role)) {
    throw new GoogleApiError(403, `This action requires ${allowed.join(' or ')} permission.`);
  }
}

function handleError(res: Response, err: unknown) {
  if (err instanceof GoogleApiError) {
    res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: err.message,
      code: err.code,
    });
    return;
  }
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
}

function validateCategory(val: unknown): PatientCategory {
  if (val === 'Ortho' || val === 'General') return val;
  throw new GoogleApiError(400, 'Category must strictly be "Ortho" or "General".');
}

function validatePatientStatus(val: unknown): PatientStatus {
  if (val === 'Active' || val === 'Inactive') return val;
  throw new GoogleApiError(400, 'Patient status must strictly be "Active" or "Inactive".');
}

function validateAppointmentStatus(val: unknown): AppointmentStatus {
  const allowed: AppointmentStatus[] = [
    'Upcoming',
    'Completed',
    'Missed',
    'Cancelled',
    'Rescheduled',
  ];
  if (typeof val === 'string' && allowed.includes(val as AppointmentStatus)) {
    return val as AppointmentStatus;
  }
  throw new GoogleApiError(400, 'Invalid appointment status.');
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  // Public health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'dentadesk' });
  });

  // All clinic API routes require verified Google OAuth Bearer token
  app.use('/api', requireAuth);

  // Discover existing PATIENT MANAGEMENT SYSTEM spreadsheet or list calendars
  app.get('/api/workspace/bootstrap', async (req: AuthedRequest, res) => {
    try {
      const requestedId = String(req.query.spreadsheetId || '').trim();
      let sheet: { id: string; name: string } | null = null;

      if (requestedId && /^[a-zA-Z0-9_-]{10,}$/.test(requestedId)) {
        try {
          const meta = await getSpreadsheetMetadata(req.accessToken!, requestedId);
          sheet = { id: meta.spreadsheetId, name: meta.properties.title };
        } catch {
          sheet = null;
        }
      }

      if (!sheet) {
        const found = await findPrimaryClinicSpreadsheet(req.accessToken!);
        if (found) {
          sheet = { id: found.id, name: found.name };
        }
      }

      const calendars = await listGoogleCalendars(req.accessToken!).catch(() => []);
      res.json({
        user: req.googleUser,
        spreadsheet: sheet,
        calendars,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Create a new PATIENT MANAGEMENT SYSTEM spreadsheet or initialize an existing one
  app.post('/api/workspace/init-spreadsheet', async (req: AuthedRequest, res) => {
    try {
      const timeZone = String(req.body?.timeZone || 'Asia/Karachi').trim();
      const existingId = String(req.body?.spreadsheetId || '').trim();
      let result: { spreadsheetId: string; spreadsheetName: string };

      if (existingId && /^[a-zA-Z0-9_-]{10,}$/.test(existingId)) {
        const meta = await getSpreadsheetMetadata(req.accessToken!, existingId);
        await ensureClinicSchema(req.accessToken!, existingId, req.googleUser!, timeZone);
        result = {
          spreadsheetId: meta.spreadsheetId,
          spreadsheetName: meta.properties.title,
        };
      } else {
        result = await createClinicSpreadsheet(req.accessToken!, req.googleUser!, timeZone);
      }

      const data = await readAllClinicData(req.accessToken!, result.spreadsheetId);
      const role =
        resolveUserRole(data.users, req.googleUser!.email, data.settings.connectedAccount) ||
        'Administrator';
      await appendLog(
        req.accessToken!,
        result.spreadsheetId,
        'INFO',
        'init',
        `Connected spreadsheet ${result.spreadsheetName}`
      );
      res.json({ ...data, currentUserRole: role });
    } catch (err) {
      handleError(res, err);
    }
  });

  // List Google Drive spreadsheets for bulk import or connecting
  app.get('/api/drive/spreadsheets', async (req: AuthedRequest, res) => {
    try {
      const search = String(req.query.q || '').trim();
      const files = await listDriveSpreadsheets(req.accessToken!, search);
      res.json({ files });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Get tabs of a selected Google Spreadsheet for bulk import
  app.get('/api/drive/spreadsheets/:id/tabs', async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{10,}$/.test(id)) {
        throw new GoogleApiError(400, 'Invalid spreadsheet ID.');
      }
      const meta = await getSpreadsheetMetadata(req.accessToken!, id);
      res.json({
        spreadsheetId: meta.spreadsheetId,
        title: meta.properties.title,
        tabs: meta.sheets.map((s) => s.properties.title),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Read raw rows from a Google Spreadsheet tab for bulk import preview
  app.get('/api/drive/spreadsheets/:id/values', async (req: AuthedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const tab = String(req.query.tab || '').trim();
      if (!/^[a-zA-Z0-9_-]{10,}$/.test(id) || !tab) {
        throw new GoogleApiError(400, 'Spreadsheet ID and tab name are required.');
      }
      const escapedTab = tab.replace(/'/g, "''");
      const values = await readSheetValues(req.accessToken!, id, `'${escapedTab}'!A1:Z5000`);
      res.json({ values });
    } catch (err) {
      handleError(res, err);
    }
  });

  // List Google Calendars
  app.get('/api/calendar/list', async (req: AuthedRequest, res) => {
    try {
      const calendars = await listGoogleCalendars(req.accessToken!);
      res.json({ calendars });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Read full clinic state from Google Sheets
  app.get('/api/clinic/data', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);
      res.json({ ...data, currentUserRole: role });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Add single patient
  app.post('/api/patients', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const patientName = String(req.body?.patientName || '').trim();
      if (!patientName) throw new GoogleApiError(400, 'Patient name is required.');
      const category = validateCategory(req.body?.category);
      const status = validatePatientStatus(req.body?.status || 'Active');
      const requestedId = String(req.body?.patientId || '').trim();

      if (requestedId) {
        const dup = data.patients.find(
          (p) => p.patientId.trim().toUpperCase() === requestedId.toUpperCase()
        );
        if (dup) {
          throw new GoogleApiError(409, `Patient ID "${requestedId}" already exists.`);
        }
      }

      const patientId =
        requestedId || generateNextPatientId(data.patients.map((p) => p.patientId));
      const today = getLocalDateString(new Date(), data.settings.timeZone);
      const fileNumber = String(req.body?.fileNumber || '').trim() || undefined;
      if (fileNumber) {
        const dupOld = findDuplicateOldIdNumber(data.patients, fileNumber);
        if (dupOld) {
          throw new GoogleApiError(
            409,
            `This ID already available (${dupOld.patientName} — ${dupOld.patientId}).`
          );
        }
      }
      const familyId = String(req.body?.familyId || '').trim() || undefined;
      const patient: Patient = {
        patientId,
        fileNumber,
        familyId,
        patientName,
        category,
        phone1: normalizePhoneText(req.body?.phone1),
        phone2: normalizePhoneText(req.body?.phone2),
        phone3: normalizePhoneText(req.body?.phone3),
        additionalPhones: normalizePhoneText(req.body?.additionalPhones),
        emailAddress: String(req.body?.emailAddress || '').trim(),
        address: String(req.body?.address || '').trim(),
        status,
        addedDate: today,
        updatedDate: today,
      };

      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.PATIENTS, [
        patientToRow(patient),
      ]);
      res.status(201).json({ patient });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update existing patient (never changes Patient ID)
  app.put('/api/patients/:patientId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetId = String(req.params.patientId || '').trim().toUpperCase();
      const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === targetId);
      if (idx === -1) throw new GoogleApiError(404, 'Patient not found.');

      const existing = data.patients[idx];
      const patientName = String(req.body?.patientName ?? existing.patientName).trim();
      if (!patientName) throw new GoogleApiError(400, 'Patient name is required.');

      const nextFileNumber =
        req.body?.fileNumber !== undefined
          ? String(req.body.fileNumber || '').trim() || undefined
          : existing.fileNumber;
      if (nextFileNumber) {
        const dupOld = findDuplicateOldIdNumber(data.patients, nextFileNumber, existing.patientId);
        if (dupOld) {
          throw new GoogleApiError(
            409,
            `This ID already available (${dupOld.patientName} — ${dupOld.patientId}).`
          );
        }
      }

      const updated: Patient = {
        ...existing,
        fileNumber: nextFileNumber,
        familyId:
          req.body?.familyId !== undefined
            ? String(req.body.familyId || '').trim() || undefined
            : existing.familyId,
        patientName,
        category: req.body?.category ? validateCategory(req.body.category) : existing.category,
        phone1:
          req.body?.phone1 !== undefined ? normalizePhoneText(req.body.phone1) : existing.phone1,
        phone2:
          req.body?.phone2 !== undefined ? normalizePhoneText(req.body.phone2) : existing.phone2,
        phone3:
          req.body?.phone3 !== undefined ? normalizePhoneText(req.body.phone3) : existing.phone3,
        additionalPhones:
          req.body?.additionalPhones !== undefined
            ? normalizePhoneText(req.body.additionalPhones)
            : existing.additionalPhones,
        emailAddress:
          req.body?.emailAddress !== undefined
            ? String(req.body.emailAddress || '').trim()
            : existing.emailAddress || '',
        address:
          req.body?.address !== undefined
            ? String(req.body.address || '').trim()
            : existing.address || '',
        status: req.body?.status ? validatePatientStatus(req.body.status) : existing.status,
        updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
      };

      const updatedList = [...data.patients];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        'N',
        updatedList.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Soft-delete patient to TRASH (optionally archives linked appointments, notifications, and notes for full restore)
  app.delete('/api/patients/:patientId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetId = String(req.params.patientId || '').trim().toUpperCase();
      const target = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
      if (!target) throw new GoogleApiError(404, 'Patient not found.');

      const deleteAppointments = String(req.query.deleteAppointments ?? 'true') !== 'false';
      const archivedAppts = deleteAppointments
        ? data.appointments.filter((a) => a.patientId.trim().toUpperCase() === targetId)
        : [];
      const archivedNotifs = deleteAppointments
        ? data.notifications.filter((n) => n.patientId.trim().toUpperCase() === targetId)
        : [];
      const archivedNotes = data.patientNotes.filter(
        (n) => n.patientId.trim().toUpperCase() === targetId
      );

      const trashItem: TrashRecord = {
        trashId: generateNextTrashId(),
        itemType: 'patient',
        originalId: target.patientId,
        title: `${target.patientName} (${target.patientId})`,
        summary: `${target.category} • ${target.status}${target.fileNumber ? ` • Old ID #${target.fileNumber}` : ''} • ${archivedAppts.length} appt(s), ${archivedNotes.length} note(s)`,
        payloadJson: JSON.stringify({
          patient: target,
          appointments: archivedAppts,
          notifications: archivedNotifs,
          notes: archivedNotes,
        }),
        deletedAt: new Date().toISOString(),
        deletedBy: req.googleUser!.name || req.googleUser!.email,
      };

      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

      const remainingPatients = data.patients.filter(
        (p) => p.patientId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        'N',
        remainingPatients.map(patientToRow)
      );

      if (deleteAppointments && archivedAppts.length > 0) {
        const remainingAppointments = data.appointments.filter(
          (a) => a.patientId.trim().toUpperCase() !== targetId
        );
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          'Q',
          remainingAppointments.map(appointmentToRow)
        );
        for (const appt of archivedAppts) {
          if (appt.calendarEventId) {
            await deleteCalendarEvent({
              accessToken: req.accessToken!,
              calendarId: data.settings.calendarId,
              eventId: appt.calendarEventId,
            }).catch(() => {});
          }
        }
      }

      if (deleteAppointments && archivedNotifs.length > 0) {
        const remainingNotifications = data.notifications.filter(
          (n) => n.patientId.trim().toUpperCase() !== targetId
        );
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.NOTIFICATIONS,
          'O',
          remainingNotifications.map(notificationToRow)
        );
      }

      if (archivedNotes.length > 0) {
        const remainingNotes = data.patientNotes.filter(
          (n) => n.patientId.trim().toUpperCase() !== targetId
        );
        await ensurePatientNotesTab(req.accessToken!, spreadsheetId);
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENT_NOTES,
          'H',
          remainingNotes.map(patientNoteToRow)
        );
      }

      await appendLog(
        req.accessToken!,
        spreadsheetId,
        'INFO',
        'patientDelete',
        `Moved patient ${target.patientId} (${target.patientName}) to Trash.`
      );

      res.json({
        deletedPatientId: target.patientId,
        deletedAppointmentsCount: archivedAppts.length,
        trashItem,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Add live timestamped note on a patient profile (with poster attribution & doctor-role permission check)
  app.post('/api/patients/:patientId/notes', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);

      if (role === 'Doctor' && data.settings.allowDoctorNotes === false) {
        throw new GoogleApiError(
          403,
          'Doctor accounts are not allowed to post notes. Ask an Administrator to enable this in Settings.'
        );
      }

      const targetId = String(req.params.patientId || '').trim().toUpperCase();
      const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
      if (!patient) throw new GoogleApiError(404, 'Patient not found.');

      const content = String(req.body?.content || '').trim();
      if (!content) throw new GoogleApiError(400, 'Note text is required.');

      const authorType: 'staff' | 'doctor' =
        req.body?.authorType === 'doctor' ? 'doctor' : 'staff';
      const authorDoctorId =
        authorType === 'doctor' ? String(req.body?.authorDoctorId || '').trim() || undefined : undefined;
      const authorName =
        String(req.body?.authorName || '').trim() ||
        req.googleUser!.name ||
        req.googleUser!.email.split('@')[0];

      await ensurePatientNotesTab(req.accessToken!, spreadsheetId);

      const note: PatientNote = {
        noteId: `NOTE-${Date.now()}-${Math.floor(Math.random() * 1000)
          .toString()
          .padStart(3, '0')}`,
        patientId: patient.patientId,
        content,
        createdAt: new Date().toISOString(),
        authorEmail: req.googleUser!.email,
        authorName,
        authorType,
        authorDoctorId,
      };

      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.PATIENT_NOTES, [
        patientNoteToRow(note),
      ]);
      res.status(201).json({ note });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Soft-delete a note from a patient profile to TRASH
  app.delete('/api/patients/:patientId/notes/:noteId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);

      if (role === 'Doctor' && data.settings.allowDoctorNotes === false) {
        throw new GoogleApiError(
          403,
          'Doctor accounts are not allowed to delete notes. Ask an Administrator to enable this in Settings.'
        );
      }

      const noteId = String(req.params.noteId || '').trim();
      const target = data.patientNotes.find((n) => n.noteId === noteId);
      if (!target) {
        throw new GoogleApiError(404, 'Note not found.');
      }

      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === target.patientId.trim().toUpperCase()
      );
      const trashItem: TrashRecord = {
        trashId: generateNextTrashId(),
        itemType: 'note',
        originalId: target.noteId,
        title: `Note on ${patient?.patientName || target.patientId}`,
        summary: target.content.slice(0, 120),
        payloadJson: JSON.stringify({ note: target }),
        deletedAt: new Date().toISOString(),
        deletedBy: req.googleUser!.name || req.googleUser!.email,
      };

      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

      const remaining = data.patientNotes.filter((n) => n.noteId !== noteId);
      await ensurePatientNotesTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENT_NOTES,
        'H',
        remaining.map(patientNoteToRow)
      );
      res.json({ deletedNoteId: noteId, trashItem });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Batch bulk import patients (preserves IDs, leading-zero phone numbers, updates selected duplicates safely)
  app.post('/api/patients/bulk-import', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const incoming: Array<{
        patientId: string;
        fileNumber?: string;
        patientName: string;
        category: PatientCategory;
        phone1: string;
        phone2: string;
        phone3: string;
        additionalPhones: string;
        emailAddress?: string;
        address?: string;
        addedDate?: string;
        updatedDate?: string;
        status: PatientStatus;
        action: 'import' | 'update';
      }> = Array.isArray(req.body?.records) ? req.body.records : [];

      if (incoming.length === 0) {
        throw new GoogleApiError(400, 'No valid patient records provided for import.');
      }
      if (incoming.length > 5000) {
        throw new GoogleApiError(400, 'Maximum 5,000 records per import batch.');
      }

      const today = getLocalDateString(new Date(), data.settings.timeZone);
      const byId = new Map<string, number>();
      const working = [...data.patients];
      working.forEach((p, idx) => byId.set(p.patientId.trim().toUpperCase(), idx));

      let importedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      const toAppend: Patient[] = [];

      for (const rec of incoming) {
        const id = String(rec.patientId || '').trim();
        const name = String(rec.patientName || '').trim();
        if (!id || !name) {
          skippedCount += 1;
          continue;
        }
        const category = validateCategory(rec.category);
        const status = validatePatientStatus(rec.status || 'Active');
        const key = id.toUpperCase();

        if (byId.has(key)) {
          if (rec.action === 'update') {
            const idx = byId.get(key)!;
            const prev = working[idx];
            working[idx] = {
              ...prev,
              fileNumber:
                rec.fileNumber !== undefined
                  ? String(rec.fileNumber || '').trim() || prev.fileNumber
                  : prev.fileNumber,
              patientName: name,
              category,
              phone1: normalizePhoneText(rec.phone1),
              phone2: normalizePhoneText(rec.phone2),
              phone3: normalizePhoneText(rec.phone3),
              additionalPhones: normalizePhoneText(rec.additionalPhones),
              emailAddress:
                rec.emailAddress !== undefined
                  ? String(rec.emailAddress || '').trim()
                  : prev.emailAddress || '',
              address:
                rec.address !== undefined
                  ? String(rec.address || '').trim()
                  : prev.address || '',
              status,
              updatedDate: String(rec.updatedDate || '').trim() || today,
            };
            updatedCount += 1;
          } else {
            skippedCount += 1;
          }
        } else {
          const newPatient: Patient = {
            patientId: id,
            fileNumber: String(rec.fileNumber || '').trim() || undefined,
            patientName: name,
            category,
            phone1: normalizePhoneText(rec.phone1),
            phone2: normalizePhoneText(rec.phone2),
            phone3: normalizePhoneText(rec.phone3),
            additionalPhones: normalizePhoneText(rec.additionalPhones),
            emailAddress: String(rec.emailAddress || '').trim(),
            address: String(rec.address || '').trim(),
            status,
            addedDate: String(rec.addedDate || '').trim() || today,
            updatedDate: String(rec.updatedDate || '').trim() || today,
          };
          working.push(newPatient);
          toAppend.push(newPatient);
          byId.set(key, working.length - 1);
          importedCount += 1;
        }
      }

      if (updatedCount > 0) {
        // Rewrite full PATIENTS tab safely so existing rows update in place without duplicates
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          'N',
          working.map(patientToRow)
        );
      } else if (toAppend.length > 0) {
        // Fast batch append for pure new patient imports
        await appendRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          toAppend.map(patientToRow)
        );
      }

      await appendLog(
        req.accessToken!,
        spreadsheetId,
        'INFO',
        'bulkImport',
        `Imported ${importedCount}, updated ${updatedCount}, skipped ${skippedCount} patients.`
      );

      res.json({
        importedCount,
        updatedCount,
        skippedCount,
        patients: working,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Doctors CRUD (no deletion; deactivate preserves history)
  app.post('/api/doctors', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      const doctorName = String(req.body?.doctorName || '').trim();
      if (!doctorName) throw new GoogleApiError(400, 'Doctor name is required.');

      const doctor: Doctor = {
        doctorId: generateNextDoctorId(data.doctors.map((d) => d.doctorId)),
        doctorName,
        status: req.body?.status === 'Inactive' ? 'Inactive' : 'Active',
        addedDate: getLocalDateString(new Date(), data.settings.timeZone),
      };

      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.DOCTORS, [
        doctorToRow(doctor),
      ]);
      res.status(201).json({ doctor });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/doctors/:doctorId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      const targetId = String(req.params.doctorId || '').trim().toUpperCase();
      const idx = data.doctors.findIndex((d) => d.doctorId.trim().toUpperCase() === targetId);
      if (idx === -1) throw new GoogleApiError(404, 'Doctor not found.');

      const existing = data.doctors[idx];
      const doctorName = String(req.body?.doctorName ?? existing.doctorName).trim();
      if (!doctorName) throw new GoogleApiError(400, 'Doctor name is required.');

      const updated: Doctor = {
        ...existing,
        doctorName,
        status: req.body?.status === 'Inactive' ? 'Inactive' : 'Active',
      };
      const updatedList = [...data.doctors];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.DOCTORS,
        'D',
        updatedList.map(doctorToRow)
      );
      res.json({ doctor: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Soft-delete doctor to TRASH (historical appointments keep the stored doctor name text)
  app.delete('/api/doctors/:doctorId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      const targetId = String(req.params.doctorId || '').trim().toUpperCase();
      const target = data.doctors.find((d) => d.doctorId.trim().toUpperCase() === targetId);
      if (!target) throw new GoogleApiError(404, 'Doctor not found.');

      const trashItem: TrashRecord = {
        trashId: generateNextTrashId(),
        itemType: 'doctor',
        originalId: target.doctorId,
        title: `${target.doctorName} (${target.doctorId})`,
        summary: `Doctor • ${target.status}`,
        payloadJson: JSON.stringify({ doctor: target }),
        deletedAt: new Date().toISOString(),
        deletedBy: req.googleUser!.name || req.googleUser!.email,
      };

      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

      const remaining = data.doctors.filter(
        (d) => d.doctorId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.DOCTORS,
        'D',
        remaining.map(doctorToRow)
      );

      await appendLog(
        req.accessToken!,
        spreadsheetId,
        'INFO',
        'doctorDelete',
        `Moved doctor ${target.doctorId} (${target.doctorName}) to Trash.`
      );
      res.json({ deletedDoctorId: target.doctorId, trashItem });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Soft-delete single appointment to TRASH
  app.delete('/api/appointments/:appointmentId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetId = String(req.params.appointmentId || '').trim().toUpperCase();
      const target = data.appointments.find(
        (a) => a.appointmentId.trim().toUpperCase() === targetId
      );
      if (!target) throw new GoogleApiError(404, 'Appointment not found.');

      const archivedNotifs = data.notifications.filter(
        (n) => n.appointmentId.trim().toUpperCase() === targetId
      );
      const trashItem: TrashRecord = {
        trashId: generateNextTrashId(),
        itemType: 'appointment',
        originalId: target.appointmentId,
        title: `${target.patientName} — ${target.date} ${target.time}`,
        summary: `${target.doctorName} • ${target.status}`,
        payloadJson: JSON.stringify({ appointment: target, notifications: archivedNotifs }),
        deletedAt: new Date().toISOString(),
        deletedBy: req.googleUser!.name || req.googleUser!.email,
      };

      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

      const remainingAppts = data.appointments.filter(
        (a) => a.appointmentId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.APPOINTMENTS,
        'Q',
        remainingAppts.map(appointmentToRow)
      );

      if (archivedNotifs.length > 0) {
        const remainingNotifs = data.notifications.filter(
          (n) => n.appointmentId.trim().toUpperCase() !== targetId
        );
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.NOTIFICATIONS,
          'O',
          remainingNotifs.map(notificationToRow)
        );
      }

      if (target.calendarEventId) {
        await deleteCalendarEvent({
          accessToken: req.accessToken!,
          calendarId: data.settings.calendarId,
          eventId: target.calendarEventId,
        }).catch(() => {});
      }

      res.json({ deletedAppointmentId: target.appointmentId, trashItem });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Schedule new appointment + create real Google Calendar event
  app.post('/api/appointments', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const patientId = String(req.body?.patientId || '').trim();
      const doctorId = String(req.body?.doctorId || '').trim();
      const date = String(req.body?.date || '').trim();
      const time = String(req.body?.time || '').trim();
      const durationMinutes = Math.max(
        5,
        Math.min(
          480,
          parseInt(String(req.body?.durationMinutes || data.settings.defaultDurationMinutes), 10) ||
            30
        )
      );
      const notes = String(req.body?.notes || '').trim();

      if (
        !patientId ||
        !doctorId ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !/^\d{2}:\d{2}$/.test(time)
      ) {
        throw new GoogleApiError(
          400,
          'Patient, doctor, valid date (YYYY-MM-DD), and time (HH:mm) are required.'
        );
      }

      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === patientId.toUpperCase()
      );
      if (!patient) throw new GoogleApiError(404, 'Selected patient not found.');

      const doctor = data.doctors.find(
        (d) => d.doctorId.trim().toUpperCase() === doctorId.toUpperCase()
      );
      if (!doctor) throw new GoogleApiError(404, 'Selected doctor not found.');

      const nowIso = new Date().toISOString();
      const appt: Appointment = {
        appointmentId: generateNextAppointmentId(data.appointments.map((a) => a.appointmentId)),
        patientId: patient.patientId,
        patientName: patient.patientName,
        doctorId: doctor.doctorId,
        doctorName: doctor.doctorName,
        date,
        time,
        durationMinutes,
        status: 'Upcoming',
        notes,
        createdDate: nowIso,
        updatedDate: nowIso,
        calendarEventId: '',
        originalAppointmentId: '',
        reminder24hSent: false,
        reminder1hSent: false,
        missedAlertSent: false,
      };

      // Create Google Calendar event first so we can persist the real Calendar Event ID
      let calendarError: string | null = null;
      try {
        appt.calendarEventId = await createCalendarEvent({
          accessToken: req.accessToken!,
          calendarId: data.settings.calendarId,
          appointment: appt,
          patient,
          timeZone: data.settings.timeZone,
        });
      } catch (err) {
        calendarError = err instanceof Error ? err.message : 'Calendar event sync failed';
        await appendLog(
          req.accessToken!,
          spreadsheetId,
          'WARN',
          'calendar',
          `Event create failed for ${appt.appointmentId}: ${calendarError}`
        );
      }

      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.APPOINTMENTS, [
        appointmentToRow(appt),
      ]);
      res.status(201).json({ appointment: appt, calendarWarning: calendarError });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update appointment (edit, mark completed, mark missed, cancel) + sync Google Calendar
  app.put('/api/appointments/:appointmentId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);

      const targetId = String(req.params.appointmentId || '').trim().toUpperCase();
      const idx = data.appointments.findIndex(
        (a) => a.appointmentId.trim().toUpperCase() === targetId
      );
      if (idx === -1) throw new GoogleApiError(404, 'Appointment not found.');

      const existing = data.appointments[idx];
      const nextStatus = req.body?.status
        ? validateAppointmentStatus(req.body.status)
        : existing.status;

      // Doctors may mark appointments completed/missed, while editing schedule/cancelling requires Admin/Reception
      const isScheduleEdit =
        (req.body?.date && req.body.date !== existing.date) ||
        (req.body?.time && req.body.time !== existing.time) ||
        (req.body?.doctorId && req.body.doctorId !== existing.doctorId) ||
        nextStatus === 'Cancelled';
      if (isScheduleEdit && role === 'Doctor') {
        throw new GoogleApiError(
          403,
          'Only Administrator or Reception can reschedule, edit times, or cancel.'
        );
      }

      let doctorId = existing.doctorId;
      let doctorName = existing.doctorName;
      if (req.body?.doctorId && req.body.doctorId !== existing.doctorId) {
        const doc = data.doctors.find(
          (d) =>
            d.doctorId.trim().toUpperCase() === String(req.body.doctorId).trim().toUpperCase()
        );
        if (!doc) throw new GoogleApiError(404, 'Selected doctor not found.');
        doctorId = doc.doctorId;
        doctorName = doc.doctorName;
      }

      const date = req.body?.date ? String(req.body.date).trim() : existing.date;
      const time = req.body?.time ? String(req.body.time).trim() : existing.time;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        throw new GoogleApiError(400, 'Valid date (YYYY-MM-DD) and time (HH:mm) are required.');
      }

      const updated: Appointment = {
        ...existing,
        doctorId,
        doctorName,
        date,
        time,
        durationMinutes:
          req.body?.durationMinutes !== undefined
            ? Math.max(
                5,
                Math.min(
                  480,
                  parseInt(String(req.body.durationMinutes), 10) || existing.durationMinutes
                )
              )
            : existing.durationMinutes,
        status: nextStatus,
        notes: req.body?.notes !== undefined ? String(req.body.notes).trim() : existing.notes,
        updatedDate: new Date().toISOString(),
      };

      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === updated.patientId.toUpperCase()
      );

      let calendarWarning: string | null = null;
      try {
        updated.calendarEventId = await updateCalendarEvent({
          accessToken: req.accessToken!,
          calendarId: data.settings.calendarId,
          eventId: updated.calendarEventId,
          appointment: updated,
          patient,
          timeZone: data.settings.timeZone,
        });
      } catch (err) {
        calendarWarning = err instanceof Error ? err.message : 'Calendar update failed';
        await appendLog(
          req.accessToken!,
          spreadsheetId,
          'WARN',
          'calendar',
          `Event update failed for ${updated.appointmentId}: ${calendarWarning}`
        );
      }

      const allAppointments = [...data.appointments];
      allAppointments[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.APPOINTMENTS,
        'Q',
        allAppointments.map(appointmentToRow)
      );
      res.json({ appointment: updated, calendarWarning });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Reschedule appointment — preserves original record as 'Rescheduled' and creates a linked new record
  app.post('/api/appointments/:appointmentId/reschedule', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetId = String(req.params.appointmentId || '').trim().toUpperCase();
      const idx = data.appointments.findIndex(
        (a) => a.appointmentId.trim().toUpperCase() === targetId
      );
      if (idx === -1) throw new GoogleApiError(404, 'Original appointment not found.');

      const orig = data.appointments[idx];
      const date = String(req.body?.date || '').trim();
      const time = String(req.body?.time || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
        throw new GoogleApiError(400, 'New valid date and time are required.');
      }

      const doctorId = req.body?.doctorId ? String(req.body.doctorId).trim() : orig.doctorId;
      const doctor = data.doctors.find(
        (d) => d.doctorId.trim().toUpperCase() === doctorId.toUpperCase()
      );
      const doctorName = doctor ? doctor.doctorName : orig.doctorName;
      const nowIso = new Date().toISOString();

      const updatedOriginal: Appointment = {
        ...orig,
        status: 'Rescheduled',
        updatedDate: nowIso,
      };

      const newAppt: Appointment = {
        appointmentId: generateNextAppointmentId(data.appointments.map((a) => a.appointmentId)),
        patientId: orig.patientId,
        patientName: orig.patientName,
        doctorId: doctor ? doctor.doctorId : orig.doctorId,
        doctorName,
        date,
        time,
        durationMinutes: Math.max(
          5,
          Math.min(
            480,
            parseInt(String(req.body?.durationMinutes || orig.durationMinutes), 10) ||
              orig.durationMinutes
          )
        ),
        status: 'Upcoming',
        notes: req.body?.notes !== undefined ? String(req.body.notes).trim() : orig.notes,
        createdDate: nowIso,
        updatedDate: nowIso,
        calendarEventId: '',
        originalAppointmentId: orig.appointmentId,
        reminder24hSent: false,
        reminder1hSent: false,
        missedAlertSent: false,
      };

      const patient = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === orig.patientId.toUpperCase()
      );

      let calendarWarning: string | null = null;
      try {
        if (updatedOriginal.calendarEventId) {
          await updateCalendarEvent({
            accessToken: req.accessToken!,
            calendarId: data.settings.calendarId,
            eventId: updatedOriginal.calendarEventId,
            appointment: updatedOriginal,
            patient,
            timeZone: data.settings.timeZone,
          });
        }
        newAppt.calendarEventId = await createCalendarEvent({
          accessToken: req.accessToken!,
          calendarId: data.settings.calendarId,
          appointment: newAppt,
          patient,
          timeZone: data.settings.timeZone,
        });
      } catch (err) {
        calendarWarning = err instanceof Error ? err.message : 'Calendar sync failed';
      }

      const allAppointments = [...data.appointments];
      allAppointments[idx] = updatedOriginal;
      allAppointments.push(newAppt);

      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.APPOINTMENTS,
        'Q',
        allAppointments.map(appointmentToRow)
      );

      res.status(201).json({
        originalAppointment: updatedOriginal,
        newAppointment: newAppt,
        calendarWarning,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Run live missed appointment detection + reminder generation + optional Calendar sync
  app.post('/api/alerts/check', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);

      const patientsById = new Map(
        data.patients.map((p) => [p.patientId.trim().toUpperCase(), p])
      );

      const { newlyMissedAppointments, alertsToCreate } = detectPendingAlerts({
        appointments: data.appointments,
        patientsById,
        existingNotifications: data.notifications,
        settings: data.settings,
        nowMs: Date.now(),
      });

      let updatedAppointments = [...data.appointments];
      const missedIds = new Set(newlyMissedAppointments.map((a) => a.appointmentId));
      const rem24Ids = new Set(
        alertsToCreate.filter((n) => n.type === 'upcoming_24h').map((n) => n.appointmentId)
      );
      const rem1Ids = new Set(
        alertsToCreate.filter((n) => n.type === 'upcoming_1h').map((n) => n.appointmentId)
      );
      const missedAlertIds = new Set(
        alertsToCreate.filter((n) => n.type === 'missed').map((n) => n.appointmentId)
      );

      let appointmentsDirty = false;
      const nowIso = new Date().toISOString();

      updatedAppointments = updatedAppointments.map((a) => {
        let changed = false;
        const copy = { ...a };
        if (missedIds.has(a.appointmentId) && a.status === 'Upcoming') {
          copy.status = 'Missed';
          copy.updatedDate = nowIso;
          changed = true;
        }
        if (rem24Ids.has(a.appointmentId) && !a.reminder24hSent) {
          copy.reminder24hSent = true;
          changed = true;
        }
        if (rem1Ids.has(a.appointmentId) && !a.reminder1hSent) {
          copy.reminder1hSent = true;
          changed = true;
        }
        if (missedAlertIds.has(a.appointmentId) && !a.missedAlertSent) {
          copy.missedAlertSent = true;
          changed = true;
        }
        if (changed) appointmentsDirty = true;
        return copy;
      });

      if (appointmentsDirty) {
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          'Q',
          updatedAppointments.map(appointmentToRow)
        );

        // Update Calendar events for newly missed appointments
        for (const missed of newlyMissedAppointments) {
          const updated = updatedAppointments.find(
            (a) => a.appointmentId === missed.appointmentId
          );
          if (updated?.calendarEventId) {
            await updateCalendarEvent({
              accessToken: req.accessToken!,
              calendarId: data.settings.calendarId,
              eventId: updated.calendarEventId,
              appointment: updated,
              patient: patientsById.get(updated.patientId.toUpperCase()),
              timeZone: data.settings.timeZone,
            }).catch(() => {});
          }
        }
      }

      if (alertsToCreate.length > 0) {
        await appendRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.NOTIFICATIONS,
          alertsToCreate.map(notificationToRow)
        );
      }

      res.json({
        newlyMissedCount: newlyMissedAppointments.length,
        newAlerts: alertsToCreate,
        appointments: updatedAppointments,
        notifications: [...data.notifications, ...alertsToCreate],
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update notification read/dismissed status in Google Sheets
  app.put('/api/notifications/:notificationId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);

      const targetId = String(req.params.notificationId || '').trim();
      const idx = data.notifications.findIndex((n) => n.notificationId === targetId);
      if (idx === -1) throw new GoogleApiError(404, 'Notification not found.');

      const updatedList = [...data.notifications];
      updatedList[idx] = {
        ...updatedList[idx],
        read: req.body?.read !== undefined ? Boolean(req.body.read) : updatedList[idx].read,
        dismissed:
          req.body?.dismissed !== undefined
            ? Boolean(req.body.dismissed)
            : updatedList[idx].dismissed,
      };

      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.NOTIFICATIONS,
        'O',
        updatedList.map(notificationToRow)
      );
      res.json({ notification: updatedList[idx] });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/notifications/mark-all-read', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception', 'Doctor']);

      const updatedList = data.notifications.map((n) => ({ ...n, read: true }));
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.NOTIFICATIONS,
        'O',
        updatedList.map(notificationToRow)
      );
      res.json({ notifications: updatedList });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Incremental Google Calendar -> Google Sheets sync using syncToken
  app.post('/api/calendar/sync', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const changes = await syncCalendarChanges(
        req.accessToken!,
        data.settings.calendarId,
        data.settings.calendarSyncToken || undefined
      );

      let syncedCount = 0;
      const updatedAppointments = [...data.appointments];
      const byEventId = new Map<string, number>();
      updatedAppointments.forEach((a, i) => {
        if (a.calendarEventId) byEventId.set(a.calendarEventId, i);
      });

      for (const ev of changes.events) {
        const apptIdx =
          byEventId.get(ev.id) ??
          updatedAppointments.findIndex(
            (a) => a.appointmentId === ev.extendedProperties?.private?.dentadeskAppointmentId
          );
        if (apptIdx === -1) continue;

        const curr = updatedAppointments[apptIdx];
        if (ev.status === 'cancelled' && curr.status === 'Upcoming') {
          updatedAppointments[apptIdx] = {
            ...curr,
            status: 'Cancelled',
            updatedDate: new Date().toISOString(),
          };
          syncedCount += 1;
          continue;
        }
        if (ev.start?.dateTime && curr.status === 'Upcoming') {
          const startDt = new Date(ev.start.dateTime);
          const localDate = getLocalDateString(startDt, data.settings.timeZone);
          const timeParts = new Intl.DateTimeFormat('en-GB', {
            timeZone: data.settings.timeZone,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).format(startDt);
          if (localDate !== curr.date || timeParts !== curr.time) {
            updatedAppointments[apptIdx] = {
              ...curr,
              date: localDate,
              time: timeParts,
              updatedDate: new Date().toISOString(),
            };
            syncedCount += 1;
          }
        }
      }

      if (syncedCount > 0) {
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          'Q',
          updatedAppointments.map(appointmentToRow)
        );
      }

      const nextSettings: AppSettings = {
        ...data.settings,
        calendarSyncToken: changes.nextSyncToken,
        lastSyncedAt: new Date().toISOString(),
      };
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.SETTINGS,
        'B',
        settingsToRows(nextSettings)
      );

      res.json({
        syncedChanges: syncedCount,
        settings: nextSettings,
        appointments: updatedAppointments,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Update Settings (Administrator only)
  app.put('/api/settings', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      const incoming = req.body || {};
      const next: AppSettings = {
        ...data.settings,
        calendarId: String(incoming.calendarId ?? data.settings.calendarId).trim() || 'primary',
        calendarName:
          String(incoming.calendarName ?? data.settings.calendarName).trim() || 'Primary Calendar',
        timeZone: String(incoming.timeZone ?? data.settings.timeZone).trim() || 'Asia/Karachi',
        defaultDurationMinutes: Math.max(
          5,
          Math.min(
            240,
            parseInt(
              String(incoming.defaultDurationMinutes ?? data.settings.defaultDurationMinutes),
              10
            ) || 30
          )
        ),
        gracePeriodMinutes: Math.max(
          5,
          Math.min(
            240,
            parseInt(
              String(incoming.gracePeriodMinutes ?? data.settings.gracePeriodMinutes),
              10
            ) || 30
          )
        ),
        reminder24hEnabled:
          incoming.reminder24hEnabled !== undefined
            ? Boolean(incoming.reminder24hEnabled)
            : data.settings.reminder24hEnabled,
        reminder1hEnabled:
          incoming.reminder1hEnabled !== undefined
            ? Boolean(incoming.reminder1hEnabled)
            : data.settings.reminder1hEnabled,
        reminder15mEnabled:
          incoming.reminder15mEnabled !== undefined
            ? Boolean(incoming.reminder15mEnabled)
            : data.settings.reminder15mEnabled,
        missedAlertsEnabled:
          incoming.missedAlertsEnabled !== undefined
            ? Boolean(incoming.missedAlertsEnabled)
            : data.settings.missedAlertsEnabled,
        browserNotificationsEnabled:
          incoming.browserNotificationsEnabled !== undefined
            ? Boolean(incoming.browserNotificationsEnabled)
            : data.settings.browserNotificationsEnabled,
        emailNotificationsEnabled:
          incoming.emailNotificationsEnabled !== undefined
            ? Boolean(incoming.emailNotificationsEnabled)
            : data.settings.emailNotificationsEnabled,
        notificationRecipients: String(
          incoming.notificationRecipients ?? data.settings.notificationRecipients
        ).trim(),
        clinicName:
          String(incoming.clinicName ?? data.settings.clinicName).trim() || 'DentaDesk Clinic',
        allowDoctorNotes:
          incoming.allowDoctorNotes !== undefined
            ? Boolean(incoming.allowDoctorNotes)
            : data.settings.allowDoctorNotes,
        lastSyncedAt: new Date().toISOString(),
      };

      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.SETTINGS,
        'B',
        settingsToRows(next)
      );
      res.json({ settings: next });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Authorized Users CRUD (Administrator only)
  app.post('/api/users', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      const email = String(req.body?.email || '').trim().toLowerCase();
      const name = String(req.body?.name || '').trim();
      const userRole: UserRole =
        req.body?.role === 'Administrator' || req.body?.role === 'Doctor'
          ? req.body.role
          : 'Reception';

      if (!email || !email.includes('@')) {
        throw new GoogleApiError(400, 'A valid Google email address is required.');
      }
      if (data.users.some((u) => u.email.toLowerCase() === email)) {
        throw new GoogleApiError(409, 'This email is already registered.');
      }

      const newUser: UserRecord = {
        userId: `USR-${String(data.users.length + 1).padStart(3, '0')}`,
        email,
        name: name || email.split('@')[0],
        role: userRole,
        status: 'Active',
        addedDate: getLocalDateString(new Date(), data.settings.timeZone),
      };

      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.USERS, [userToRow(newUser)]);
      res.status(201).json({ user: newUser });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/users/:userId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      const targetId = String(req.params.userId || '').trim();
      const idx = data.users.findIndex((u) => u.userId === targetId);
      if (idx === -1) throw new GoogleApiError(404, 'User not found.');

      const existing = data.users[idx];
      const nextRole: UserRole =
        req.body?.role === 'Administrator' ||
        req.body?.role === 'Reception' ||
        req.body?.role === 'Doctor'
          ? req.body.role
          : existing.role;
      const nextStatus = req.body?.status === 'Inactive' ? 'Inactive' : 'Active';

      const updated: UserRecord = {
        ...existing,
        name: String(req.body?.name ?? existing.name).trim() || existing.name,
        role: nextRole,
        status: nextStatus,
      };
      const updatedList = [...data.users];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.USERS,
        'F',
        updatedList.map(userToRow)
      );
      res.json({ user: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---------- Families CRUD ----------
  app.post('/api/families', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const familyName = String(req.body?.familyName || '').trim();
      if (!familyName) throw new GoogleApiError(400, 'Family name is required.');
      const notes = String(req.body?.notes || '').trim();
      const memberIds: string[] = Array.isArray(req.body?.memberIds)
        ? req.body.memberIds.map((m: unknown) => String(m || '').trim().toUpperCase()).filter(Boolean)
        : [];

      const family: Family = {
        familyId: generateNextFamilyId(data.families.map((f) => f.familyId)),
        familyName,
        notes,
        createdDate: getLocalDateString(new Date(), data.settings.timeZone),
      };

      await ensureFamiliesTab(req.accessToken!, spreadsheetId);
      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.FAMILIES, [familyToRow(family)]);

      let updatedPatients = data.patients;
      if (memberIds.length > 0) {
        const set = new Set(memberIds);
        updatedPatients = data.patients.map((p) =>
          set.has(p.patientId.trim().toUpperCase()) ? { ...p, familyId: family.familyId } : p
        );
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          'N',
          updatedPatients.map(patientToRow)
        );
      }

      res.status(201).json({ family, patients: updatedPatients });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/families/:familyId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetId = String(req.params.familyId || '').trim().toUpperCase();
      const idx = data.families.findIndex((f) => f.familyId.trim().toUpperCase() === targetId);
      if (idx === -1) throw new GoogleApiError(404, 'Family not found.');

      const existing = data.families[idx];
      const familyName = String(req.body?.familyName ?? existing.familyName).trim();
      if (!familyName) throw new GoogleApiError(400, 'Family name is required.');

      const updated: Family = {
        ...existing,
        familyName,
        notes: req.body?.notes !== undefined ? String(req.body.notes || '').trim() : existing.notes,
      };
      const list = [...data.families];
      list[idx] = updated;
      await ensureFamiliesTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.FAMILIES,
        'D',
        list.map(familyToRow)
      );
      res.json({ family: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/families/:familyId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetId = String(req.params.familyId || '').trim().toUpperCase();
      const target = data.families.find((f) => f.familyId.trim().toUpperCase() === targetId);
      if (!target) throw new GoogleApiError(404, 'Family not found.');

      const memberIds = data.patients
        .filter((p) => (p.familyId || '').trim().toUpperCase() === targetId)
        .map((p) => p.patientId);

      const trashItem: TrashRecord = {
        trashId: generateNextTrashId(),
        itemType: 'family',
        originalId: target.familyId,
        title: `${target.familyName} (${target.familyId})`,
        summary: `Family • ${memberIds.length} member(s) unlinked`,
        payloadJson: JSON.stringify({ family: target, memberIds }),
        deletedAt: new Date().toISOString(),
        deletedBy: req.googleUser!.name || req.googleUser!.email,
      };

      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

      const remainingFamilies = data.families.filter(
        (f) => f.familyId.trim().toUpperCase() !== targetId
      );
      await ensureFamiliesTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.FAMILIES,
        'D',
        remainingFamilies.map(familyToRow)
      );

      let updatedPatients = data.patients;
      if (memberIds.length > 0) {
        updatedPatients = data.patients.map((p) =>
          (p.familyId || '').trim().toUpperCase() === targetId ? { ...p, familyId: undefined } : p
        );
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          'N',
          updatedPatients.map(patientToRow)
        );
      }

      res.json({ deletedFamilyId: target.familyId, trashItem, patients: updatedPatients });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/families/:familyId/members', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const targetFamilyId = String(req.params.familyId || '').trim().toUpperCase();
      const family = data.families.find((f) => f.familyId.trim().toUpperCase() === targetFamilyId);
      if (!family) throw new GoogleApiError(404, 'Family not found.');

      const patientId = String(req.body?.patientId || '').trim().toUpperCase();
      const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === patientId);
      if (idx === -1) throw new GoogleApiError(404, 'Patient not found.');

      const updated: Patient = {
        ...data.patients[idx],
        familyId: family.familyId,
        updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
      };
      const list = [...data.patients];
      list[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        'N',
        list.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/families/:familyId/members/:patientId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const patientId = String(req.params.patientId || '').trim().toUpperCase();
      const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === patientId);
      if (idx === -1) throw new GoogleApiError(404, 'Patient not found.');

      const updated: Patient = {
        ...data.patients[idx],
        familyId: undefined,
        updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
      };
      const list = [...data.patients];
      list[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        'N',
        list.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---------- Trash & Restore ----------
  app.post('/api/trash/:trashId/restore', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const trashId = String(req.params.trashId || '').trim();
      const item = data.trash.find((t) => t.trashId === trashId);
      if (!item) throw new GoogleApiError(404, 'Trash item not found.');

      let payload: any = {};
      try {
        payload = JSON.parse(item.payloadJson || '{}');
      } catch {
        throw new GoogleApiError(400, 'Archived item data could not be read.');
      }

      if (item.itemType === 'patient') {
        const patient: Patient | undefined = payload.patient;
        if (!patient) throw new GoogleApiError(400, 'Patient snapshot missing.');
        if (
          data.patients.some(
            (p) => p.patientId.trim().toUpperCase() === patient.patientId.trim().toUpperCase()
          )
        ) {
          throw new GoogleApiError(
            409,
            `Patient ID ${patient.patientId} already exists in active records.`
          );
        }
        await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.PATIENTS, [
          patientToRow(patient),
        ]);

        const archivedAppts: Appointment[] = Array.isArray(payload.appointments)
          ? payload.appointments
          : [];
        if (archivedAppts.length > 0) {
          const existingApptIds = new Set(data.appointments.map((a) => a.appointmentId));
          const toRestoreAppts = archivedAppts.filter((a) => !existingApptIds.has(a.appointmentId));
          for (const appt of toRestoreAppts) {
            if (appt.status === 'Upcoming') {
              try {
                appt.calendarEventId = await createCalendarEvent({
                  accessToken: req.accessToken!,
                  calendarId: data.settings.calendarId,
                  appointment: appt,
                  patient,
                  timeZone: data.settings.timeZone,
                });
              } catch {
                // Non-fatal during restore
              }
            }
          }
          if (toRestoreAppts.length > 0) {
            await appendRows(
              req.accessToken!,
              spreadsheetId,
              SHEET_TABS.APPOINTMENTS,
              toRestoreAppts.map(appointmentToRow)
            );
          }
        }

        const archivedNotifs: NotificationRecord[] = Array.isArray(payload.notifications)
          ? payload.notifications
          : [];
        if (archivedNotifs.length > 0) {
          const existingNIds = new Set(data.notifications.map((n) => n.notificationId));
          const toRestoreNotifs = archivedNotifs.filter((n) => !existingNIds.has(n.notificationId));
          if (toRestoreNotifs.length > 0) {
            await appendRows(
              req.accessToken!,
              spreadsheetId,
              SHEET_TABS.NOTIFICATIONS,
              toRestoreNotifs.map(notificationToRow)
            );
          }
        }

        const archivedNotes: PatientNote[] = Array.isArray(payload.notes) ? payload.notes : [];
        if (archivedNotes.length > 0) {
          await ensurePatientNotesTab(req.accessToken!, spreadsheetId);
          const existingNoteIds = new Set(data.patientNotes.map((n) => n.noteId));
          const toRestoreNotes = archivedNotes.filter((n) => !existingNoteIds.has(n.noteId));
          if (toRestoreNotes.length > 0) {
            await appendRows(
              req.accessToken!,
              spreadsheetId,
              SHEET_TABS.PATIENT_NOTES,
              toRestoreNotes.map(patientNoteToRow)
            );
          }
        }
      } else if (item.itemType === 'doctor') {
        assertRole(role, ['Administrator']);
        const doctor: Doctor | undefined = payload.doctor;
        if (!doctor) throw new GoogleApiError(400, 'Doctor snapshot missing.');
        if (
          !data.doctors.some(
            (d) => d.doctorId.trim().toUpperCase() === doctor.doctorId.trim().toUpperCase()
          )
        ) {
          await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.DOCTORS, [
            doctorToRow(doctor),
          ]);
        }
      } else if (item.itemType === 'appointment') {
        const appt: Appointment | undefined = payload.appointment;
        if (!appt) throw new GoogleApiError(400, 'Appointment snapshot missing.');
        if (
          !data.appointments.some(
            (a) => a.appointmentId.trim().toUpperCase() === appt.appointmentId.trim().toUpperCase()
          )
        ) {
          if (appt.status === 'Upcoming') {
            try {
              const patient = data.patients.find(
                (p) => p.patientId.trim().toUpperCase() === appt.patientId.trim().toUpperCase()
              );
              appt.calendarEventId = await createCalendarEvent({
                accessToken: req.accessToken!,
                calendarId: data.settings.calendarId,
                appointment: appt,
                patient,
                timeZone: data.settings.timeZone,
              });
            } catch {
              // Non-fatal
            }
          }
          await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.APPOINTMENTS, [
            appointmentToRow(appt),
          ]);
        }
        const archivedNotifs: NotificationRecord[] = Array.isArray(payload.notifications)
          ? payload.notifications
          : [];
        if (archivedNotifs.length > 0) {
          await appendRows(
            req.accessToken!,
            spreadsheetId,
            SHEET_TABS.NOTIFICATIONS,
            archivedNotifs.map(notificationToRow)
          );
        }
      } else if (item.itemType === 'note') {
        const note: PatientNote | undefined = payload.note;
        if (!note) throw new GoogleApiError(400, 'Note snapshot missing.');
        await ensurePatientNotesTab(req.accessToken!, spreadsheetId);
        if (!data.patientNotes.some((n) => n.noteId === note.noteId)) {
          await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.PATIENT_NOTES, [
            patientNoteToRow(note),
          ]);
        }
      } else if (item.itemType === 'family') {
        const family: Family | undefined = payload.family;
        if (!family) throw new GoogleApiError(400, 'Family snapshot missing.');
        await ensureFamiliesTab(req.accessToken!, spreadsheetId);
        if (
          !data.families.some(
            (f) => f.familyId.trim().toUpperCase() === family.familyId.trim().toUpperCase()
          )
        ) {
          await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.FAMILIES, [
            familyToRow(family),
          ]);
        }
        const memberIds: string[] = Array.isArray(payload.memberIds) ? payload.memberIds : [];
        if (memberIds.length > 0) {
          const set = new Set(memberIds.map((m) => String(m).trim().toUpperCase()));
          const nextPatients = data.patients.map((p) =>
            set.has(p.patientId.trim().toUpperCase()) && !p.familyId
              ? { ...p, familyId: family.familyId }
              : p
          );
          await replaceTabRows(
            req.accessToken!,
            spreadsheetId,
            SHEET_TABS.PATIENTS,
            'N',
            nextPatients.map(patientToRow)
          );
        }
      }

      const remainingTrash = data.trash.filter((t) => t.trashId !== trashId);
      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.TRASH,
        'H',
        remainingTrash.map(trashToRow)
      );

      res.json({ restoredTrashId: trashId, restoredType: item.itemType, title: item.title });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/trash/:trashId', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator', 'Reception']);

      const trashId = String(req.params.trashId || '').trim();
      const target = data.trash.find((t) => t.trashId === trashId);
      if (!target) throw new GoogleApiError(404, 'Trash item not found.');
      if (target.itemType === 'doctor' && role !== 'Administrator') {
        throw new GoogleApiError(403, 'Only Administrator can permanently delete doctors.');
      }

      const remaining = data.trash.filter((t) => t.trashId !== trashId);
      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.TRASH,
        'H',
        remaining.map(trashToRow)
      );
      res.json({ permanentlyDeletedId: trashId });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/trash', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      assertRole(role, ['Administrator']);

      await ensureTrashTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(req.accessToken!, spreadsheetId, SHEET_TABS.TRASH, 'H', []);
      res.json({ clearedCount: data.trash.length });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ---------- In-App Sheet Editor Batch Save ----------
  app.put('/api/sheet/:tabName', async (req: AuthedRequest, res) => {
    try {
      const spreadsheetId = getSpreadsheetId(req);
      const data = await readAllClinicData(req.accessToken!, spreadsheetId);
      const role = resolveUserRole(
        data.users,
        req.googleUser!.email,
        data.settings.connectedAccount
      );
      const tabName = String(req.params.tabName || '').trim().toUpperCase();
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : null;
      if (!rows) throw new GoogleApiError(400, 'Rows array is required.');

      if (tabName === 'PATIENTS') {
        assertRole(role, ['Administrator', 'Reception']);
        const seenIds = new Set<string>();
        const clean: Patient[] = rows.map((r: any, i: number) => {
          const patientId = String(r?.patientId || '').trim();
          const patientName = String(r?.patientName || '').trim();
          if (!patientId || !patientName) {
            throw new GoogleApiError(400, `Row ${i + 1}: Patient ID and Name are required.`);
          }
          const key = patientId.toUpperCase();
          if (seenIds.has(key)) {
            throw new GoogleApiError(400, `Duplicate Patient ID "${patientId}" found.`);
          }
          seenIds.add(key);
          return {
            patientId,
            fileNumber: String(r?.fileNumber || '').trim() || undefined,
            familyId: String(r?.familyId || '').trim() || undefined,
            patientName,
            category: validateCategory(r?.category || 'General'),
            phone1: normalizePhoneText(r?.phone1),
            phone2: normalizePhoneText(r?.phone2),
            phone3: normalizePhoneText(r?.phone3),
            additionalPhones: normalizePhoneText(r?.additionalPhones),
            emailAddress: String(r?.emailAddress || '').trim(),
            address: String(r?.address || '').trim(),
            status: validatePatientStatus(r?.status || 'Active'),
            addedDate: String(r?.addedDate || '').trim() || getLocalDateString(new Date(), data.settings.timeZone),
            updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
          };
        });
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENTS,
          'N',
          clean.map(patientToRow)
        );
        res.json({ tabName, count: clean.length, patients: clean });
        return;
      }

      if (tabName === 'DOCTORS') {
        assertRole(role, ['Administrator']);
        const clean: Doctor[] = rows.map((r: any, i: number) => {
          const doctorId = String(r?.doctorId || '').trim();
          const doctorName = String(r?.doctorName || '').trim();
          if (!doctorId || !doctorName) {
            throw new GoogleApiError(400, `Row ${i + 1}: Doctor ID and Name are required.`);
          }
          return {
            doctorId,
            doctorName,
            status: r?.status === 'Inactive' ? 'Inactive' : 'Active',
            addedDate: String(r?.addedDate || '').trim() || getLocalDateString(new Date(), data.settings.timeZone),
          };
        });
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.DOCTORS,
          'D',
          clean.map(doctorToRow)
        );
        res.json({ tabName, count: clean.length, doctors: clean });
        return;
      }

      if (tabName === 'APPOINTMENTS') {
        assertRole(role, ['Administrator', 'Reception']);
        const clean: Appointment[] = rows.map((r: any, i: number) => {
          const appointmentId = String(r?.appointmentId || '').trim();
          if (!appointmentId) {
            throw new GoogleApiError(400, `Row ${i + 1}: Appointment ID is required.`);
          }
          return {
            appointmentId,
            patientId: String(r?.patientId || '').trim(),
            patientName: String(r?.patientName || '').trim(),
            doctorId: String(r?.doctorId || '').trim(),
            doctorName: String(r?.doctorName || '').trim(),
            date: String(r?.date || '').trim(),
            time: String(r?.time || '').trim(),
            durationMinutes: Math.max(5, parseInt(String(r?.durationMinutes || 30), 10) || 30),
            status: validateAppointmentStatus(r?.status || 'Upcoming'),
            notes: String(r?.notes || '').trim(),
            createdDate: String(r?.createdDate || '').trim() || new Date().toISOString(),
            updatedDate: new Date().toISOString(),
            calendarEventId: String(r?.calendarEventId || '').trim(),
            originalAppointmentId: String(r?.originalAppointmentId || '').trim(),
            reminder24hSent: Boolean(r?.reminder24hSent),
            reminder1hSent: Boolean(r?.reminder1hSent),
            missedAlertSent: Boolean(r?.missedAlertSent),
          };
        });
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.APPOINTMENTS,
          'Q',
          clean.map(appointmentToRow)
        );
        res.json({ tabName, count: clean.length, appointments: clean });
        return;
      }

      throw new GoogleApiError(400, 'Unsupported sheet tab.');
    } catch (err) {
      handleError(res, err);
    }
  });

  // Return 404 JSON for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}
