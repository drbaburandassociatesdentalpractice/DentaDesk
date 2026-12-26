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
  ensurePatientNotesTab,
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
  Patient,
  PatientCategory,
  PatientNote,
  PatientStatus,
  UserRecord,
  UserRole,
} from '../src/types';
import {
  detectPendingAlerts,
  generateNextAppointmentId,
  generateNextDoctorId,
  getLocalDateString,
} from '../src/utils/appointmentLogic';
import { generateNextPatientId, normalizePhoneText } from '../src/utils/patientLogic';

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
      const patient: Patient = {
        patientId,
        fileNumber,
        patientName,
        category,
        phone1: normalizePhoneText(req.body?.phone1),
        phone2: normalizePhoneText(req.body?.phone2),
        phone3: normalizePhoneText(req.body?.phone3),
        additionalPhones: normalizePhoneText(req.body?.additionalPhones),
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

      const updated: Patient = {
        ...existing,
        fileNumber:
          req.body?.fileNumber !== undefined
            ? String(req.body.fileNumber || '').trim() || undefined
            : existing.fileNumber,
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
        status: req.body?.status ? validatePatientStatus(req.body.status) : existing.status,
        updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
      };

      const updatedList = [...data.patients];
      updatedList[idx] = updated;
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        'K',
        updatedList.map(patientToRow)
      );
      res.json({ patient: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Delete patient completely (optionally also deletes linked appointments, calendar events, notifications, and notes)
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

      const remainingPatients = data.patients.filter(
        (p) => p.patientId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENTS,
        'K',
        remainingPatients.map(patientToRow)
      );

      let deletedAppointmentsCount = 0;
      let remainingAppointments = data.appointments;
      let remainingNotifications = data.notifications;

      if (deleteAppointments) {
        const toDeleteAppts = data.appointments.filter(
          (a) => a.patientId.trim().toUpperCase() === targetId
        );
        deletedAppointmentsCount = toDeleteAppts.length;
        remainingAppointments = data.appointments.filter(
          (a) => a.patientId.trim().toUpperCase() !== targetId
        );
        if (toDeleteAppts.length > 0) {
          await replaceTabRows(
            req.accessToken!,
            spreadsheetId,
            SHEET_TABS.APPOINTMENTS,
            'Q',
            remainingAppointments.map(appointmentToRow)
          );
          for (const appt of toDeleteAppts) {
            if (appt.calendarEventId) {
              await deleteCalendarEvent({
                accessToken: req.accessToken!,
                calendarId: data.settings.calendarId,
                eventId: appt.calendarEventId,
              }).catch(() => {});
            }
          }
        }

        const filteredNotifications = data.notifications.filter(
          (n) => n.patientId.trim().toUpperCase() !== targetId
        );
        if (filteredNotifications.length !== data.notifications.length) {
          remainingNotifications = filteredNotifications;
          await replaceTabRows(
            req.accessToken!,
            spreadsheetId,
            SHEET_TABS.NOTIFICATIONS,
            'O',
            remainingNotifications.map(notificationToRow)
          );
        }
      }

      const remainingNotes = data.patientNotes.filter(
        (n) => n.patientId.trim().toUpperCase() !== targetId
      );
      if (remainingNotes.length !== data.patientNotes.length) {
        await ensurePatientNotesTab(req.accessToken!, spreadsheetId);
        await replaceTabRows(
          req.accessToken!,
          spreadsheetId,
          SHEET_TABS.PATIENT_NOTES,
          'F',
          remainingNotes.map(patientNoteToRow)
        );
      }

      await appendLog(
        req.accessToken!,
        spreadsheetId,
        'INFO',
        'patientDelete',
        `Deleted patient ${target.patientId} (${target.patientName}) and ${deletedAppointmentsCount} appointment(s).`
      );

      res.json({
        deletedPatientId: target.patientId,
        deletedAppointmentsCount,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Add live timestamped note on a patient profile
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

      const targetId = String(req.params.patientId || '').trim().toUpperCase();
      const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
      if (!patient) throw new GoogleApiError(404, 'Patient not found.');

      const content = String(req.body?.content || '').trim();
      if (!content) throw new GoogleApiError(400, 'Note text is required.');

      await ensurePatientNotesTab(req.accessToken!, spreadsheetId);

      const note: PatientNote = {
        noteId: `NOTE-${Date.now()}-${Math.floor(Math.random() * 1000)
          .toString()
          .padStart(3, '0')}`,
        patientId: patient.patientId,
        content,
        createdAt: new Date().toISOString(),
        authorEmail: req.googleUser!.email,
        authorName: req.googleUser!.name || req.googleUser!.email.split('@')[0],
      };

      await appendRows(req.accessToken!, spreadsheetId, SHEET_TABS.PATIENT_NOTES, [
        patientNoteToRow(note),
      ]);
      res.status(201).json({ note });
    } catch (err) {
      handleError(res, err);
    }
  });

  // Delete a note from a patient profile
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

      const noteId = String(req.params.noteId || '').trim();
      const remaining = data.patientNotes.filter((n) => n.noteId !== noteId);
      if (remaining.length === data.patientNotes.length) {
        throw new GoogleApiError(404, 'Note not found.');
      }

      await ensurePatientNotesTab(req.accessToken!, spreadsheetId);
      await replaceTabRows(
        req.accessToken!,
        spreadsheetId,
        SHEET_TABS.PATIENT_NOTES,
        'F',
        remaining.map(patientNoteToRow)
      );
      res.json({ deletedNoteId: noteId });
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
              status,
              updatedDate: today,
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
            status,
            addedDate: today,
            updatedDate: today,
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
          'K',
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

  // Delete doctor completely (historical appointments keep the stored doctor name text)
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
        `Deleted doctor ${target.doctorId} (${target.doctorName}).`
      );
      res.json({ deletedDoctorId: target.doctorId });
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

  // Return 404 JSON for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  return app;
}
