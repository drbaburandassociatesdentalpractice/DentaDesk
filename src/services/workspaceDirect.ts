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
} from '../../server/googleWorkspace';
import type {
  Appointment,
  AppointmentStatus,
  AppSettings,
  ClinicDataBundle,
  Doctor,
  DoctorStatus,
  Family,
  NotificationRecord,
  Patient,
  PatientCategory,
  PatientNote,
  PatientStatus,
  TrashRecord,
  UserAccountStatus,
  UserRecord,
  UserRole,
} from '../types';
import {
  detectPendingAlerts,
  generateNextAppointmentId,
  generateNextDoctorId,
  getLocalDateString,
} from '../utils/appointmentLogic';
import {
  findDuplicateOldIdNumber,
  generateNextFamilyId,
  generateNextPatientId,
  generateNextTrashId,
  normalizePhoneText,
} from '../utils/patientLogic';
import { getAccessToken } from './auth';

const INITIAL_ADMIN_EMAIL = 'drbaburandassociates@gmail.com';

let cachedUser: { token: string; user: VerifiedGoogleUser; expiresAt: number } | null = null;

async function getSession(): Promise<{ token: string; user: VerifiedGoogleUser }> {
  const token = getAccessToken();
  if (!token) {
    throw new GoogleApiError(401, 'Please sign in with Google to continue.');
  }
  if (cachedUser && cachedUser.token === token && cachedUser.expiresAt > Date.now()) {
    return { token, user: cachedUser.user };
  }
  const user = await verifyGoogleAccessToken(token);
  cachedUser = { token, user, expiresAt: Date.now() + 60_000 };
  return { token, user };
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

function assertValidSpreadsheetId(id: string): string {
  const trimmed = String(id || '').trim();
  if (!trimmed || !/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) {
    throw new GoogleApiError(400, 'Missing or invalid Spreadsheet ID.');
  }
  return trimmed;
}

/**
 * Direct client-side Google Workspace executor used automatically only when a static host
 * (such as Vercel without an active /api serverless route) returns a host-level 404.
 * Holds zero secrets and uses the signed-in user's in-memory OAuth Bearer token.
 */
export const directWorkspaceApi = {
  async bootstrap(requestedId?: string) {
    const { token, user } = await getSession();
    let sheet: { id: string; name: string } | null = null;

    if (requestedId && /^[a-zA-Z0-9_-]{10,}$/.test(requestedId.trim())) {
      try {
        const meta = await getSpreadsheetMetadata(token, requestedId.trim());
        sheet = { id: meta.spreadsheetId, name: meta.properties.title };
      } catch {
        sheet = null;
      }
    }

    if (!sheet) {
      const found = await findPrimaryClinicSpreadsheet(token);
      if (found) {
        sheet = { id: found.id, name: found.name };
      }
    }

    const calendars = await listGoogleCalendars(token).catch(() => []);
    return { user, spreadsheet: sheet, calendars };
  },

  async initSpreadsheet(params: { spreadsheetId?: string; timeZone: string }): Promise<ClinicDataBundle> {
    const { token, user } = await getSession();
    const timeZone = String(params.timeZone || 'Asia/Karachi').trim();
    const existingId = String(params.spreadsheetId || '').trim();
    let result: { spreadsheetId: string; spreadsheetName: string };

    if (existingId && /^[a-zA-Z0-9_-]{10,}$/.test(existingId)) {
      const meta = await getSpreadsheetMetadata(token, existingId);
      await ensureClinicSchema(token, existingId, user, timeZone);
      result = { spreadsheetId: meta.spreadsheetId, spreadsheetName: meta.properties.title };
    } else {
      result = await createClinicSpreadsheet(token, user, timeZone);
    }

    const data = await readAllClinicData(token, result.spreadsheetId);
    const role =
      resolveUserRole(data.users, user.email, data.settings.connectedAccount) || 'Administrator';
    await appendLog(token, result.spreadsheetId, 'INFO', 'init', `Connected spreadsheet ${result.spreadsheetName}`);
    return { ...data, currentUserRole: role };
  },

  async fetchAllData(spreadsheetId: string): Promise<ClinicDataBundle> {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);
    return { ...data, currentUserRole: role };
  },

  async listDriveSpreadsheets(query?: string) {
    const { token } = await getSession();
    const files = await listDriveSpreadsheets(token, query);
    return { files };
  },

  async getSpreadsheetTabs(spreadsheetId: string) {
    const { token } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const meta = await getSpreadsheetMetadata(token, id);
    return {
      spreadsheetId: meta.spreadsheetId,
      title: meta.properties.title,
      tabs: meta.sheets.map((s) => s.properties.title),
    };
  },

  async readSpreadsheetTabValues(spreadsheetId: string, tab: string) {
    const { token } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const safeTab = String(tab || '').trim();
    if (!safeTab) throw new GoogleApiError(400, 'Spreadsheet ID and tab name are required.');
    const escapedTab = safeTab.replace(/'/g, "''");
    const values = await readSheetValues(token, id, `'${escapedTab}'!A1:Z5000`);
    return { values };
  },

  async listCalendars() {
    const { token } = await getSession();
    const calendars = await listGoogleCalendars(token);
    return { calendars };
  },

  async createPatient(
    spreadsheetId: string,
    payload: {
      patientId?: string;
      fileNumber?: string;
      familyId?: string;
      patientName: string;
      category: PatientCategory;
      phone1: string;
      phone2: string;
      phone3: string;
      additionalPhones: string;
      emailAddress?: string;
      address?: string;
      status: PatientStatus;
    }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const patientName = String(payload.patientName || '').trim();
    if (!patientName) throw new GoogleApiError(400, 'Patient name is required.');
    const category = validateCategory(payload.category);
    const status = validatePatientStatus(payload.status || 'Active');
    const requestedId = String(payload.patientId || '').trim();

    if (requestedId) {
      const dup = data.patients.find(
        (p) => p.patientId.trim().toUpperCase() === requestedId.toUpperCase()
      );
      if (dup) throw new GoogleApiError(409, `Patient ID "${requestedId}" already exists.`);
    }

    const fileNumber = String(payload.fileNumber || '').trim() || undefined;
    if (fileNumber) {
      const dupOld = findDuplicateOldIdNumber(data.patients, fileNumber);
      if (dupOld) {
        throw new GoogleApiError(
          409,
          `This ID already available (${dupOld.patientName} — ${dupOld.patientId}).`
        );
      }
    }

    const patientId = requestedId || generateNextPatientId(data.patients.map((p) => p.patientId));
    const today = getLocalDateString(new Date(), data.settings.timeZone);
    const patient: Patient = {
      patientId,
      fileNumber,
      familyId: String(payload.familyId || '').trim() || undefined,
      patientName,
      category,
      phone1: normalizePhoneText(payload.phone1),
      phone2: normalizePhoneText(payload.phone2),
      phone3: normalizePhoneText(payload.phone3),
      additionalPhones: normalizePhoneText(payload.additionalPhones),
      emailAddress: String(payload.emailAddress || '').trim(),
      address: String(payload.address || '').trim(),
      status,
      addedDate: today,
      updatedDate: today,
    };

    await appendRows(token, id, SHEET_TABS.PATIENTS, [patientToRow(patient)]);
    return { patient };
  },

  async updatePatient(
    spreadsheetId: string,
    patientId: string,
    payload: Partial<Omit<Patient, 'patientId' | 'addedDate' | 'updatedDate'>>
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const targetId = String(patientId || '').trim().toUpperCase();
    const idx = data.patients.findIndex((p) => p.patientId.trim().toUpperCase() === targetId);
    if (idx === -1) throw new GoogleApiError(404, 'Patient not found.');

    const existing = data.patients[idx];
    const patientName = String(payload.patientName ?? existing.patientName).trim();
    if (!patientName) throw new GoogleApiError(400, 'Patient name is required.');

    const nextFileNumber =
      payload.fileNumber !== undefined
        ? String(payload.fileNumber || '').trim() || undefined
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
        payload.familyId !== undefined
          ? String(payload.familyId || '').trim() || undefined
          : existing.familyId,
      patientName,
      category: payload.category ? validateCategory(payload.category) : existing.category,
      phone1: payload.phone1 !== undefined ? normalizePhoneText(payload.phone1) : existing.phone1,
      phone2: payload.phone2 !== undefined ? normalizePhoneText(payload.phone2) : existing.phone2,
      phone3: payload.phone3 !== undefined ? normalizePhoneText(payload.phone3) : existing.phone3,
      additionalPhones:
        payload.additionalPhones !== undefined
          ? normalizePhoneText(payload.additionalPhones)
          : existing.additionalPhones,
      emailAddress:
        payload.emailAddress !== undefined
          ? String(payload.emailAddress || '').trim()
          : existing.emailAddress || '',
      address:
        payload.address !== undefined
          ? String(payload.address || '').trim()
          : existing.address || '',
      status: payload.status ? validatePatientStatus(payload.status) : existing.status,
      updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
    };

    const updatedList = [...data.patients];
    updatedList[idx] = updated;
    await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', updatedList.map(patientToRow));
    return { patient: updated };
  },

  async deletePatient(spreadsheetId: string, patientId: string, deleteAppointments = true) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const targetId = String(patientId || '').trim().toUpperCase();
    const target = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
    if (!target) throw new GoogleApiError(404, 'Patient not found.');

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
      deletedBy: user.name || user.email,
    };

    await ensureTrashTab(token, id);
    await appendRows(token, id, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

    const remainingPatients = data.patients.filter(
      (p) => p.patientId.trim().toUpperCase() !== targetId
    );
    await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', remainingPatients.map(patientToRow));

    if (deleteAppointments && archivedAppts.length > 0) {
      const remainingAppts = data.appointments.filter(
        (a) => a.patientId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', remainingAppts.map(appointmentToRow));
      for (const appt of archivedAppts) {
        if (appt.calendarEventId) {
          await deleteCalendarEvent({
            accessToken: token,
            calendarId: data.settings.calendarId,
            eventId: appt.calendarEventId,
          }).catch(() => {});
        }
      }
    }

    if (deleteAppointments && archivedNotifs.length > 0) {
      const remainingNotifs = data.notifications.filter(
        (n) => n.patientId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(token, id, SHEET_TABS.NOTIFICATIONS, 'O', remainingNotifs.map(notificationToRow));
    }

    if (archivedNotes.length > 0) {
      const remainingNotes = data.patientNotes.filter(
        (n) => n.patientId.trim().toUpperCase() !== targetId
      );
      await ensurePatientNotesTab(token, id);
      await replaceTabRows(token, id, SHEET_TABS.PATIENT_NOTES, 'H', remainingNotes.map(patientNoteToRow));
    }

    await appendLog(token, id, 'INFO', 'patientDelete', `Moved patient ${target.patientId} (${target.patientName}) to Trash.`);
    return { deletedPatientId: target.patientId, deletedAppointmentsCount: archivedAppts.length, trashItem };
  },

  async addPatientNote(
    spreadsheetId: string,
    patientId: string,
    payload: { content: string; authorType?: 'staff' | 'doctor'; authorName?: string; authorDoctorId?: string }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);

    if (role === 'Doctor' && data.settings.allowDoctorNotes === false) {
      throw new GoogleApiError(
        403,
        'Doctor accounts are not allowed to post notes. Ask an Administrator to enable this in Settings.'
      );
    }

    const targetId = String(patientId || '').trim().toUpperCase();
    const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === targetId);
    if (!patient) throw new GoogleApiError(404, 'Patient not found.');

    const trimmed = String(payload.content || '').trim();
    if (!trimmed) throw new GoogleApiError(400, 'Note text is required.');

    const authorType: 'staff' | 'doctor' = payload.authorType === 'doctor' ? 'doctor' : 'staff';
    const authorDoctorId =
      authorType === 'doctor' ? String(payload.authorDoctorId || '').trim() || undefined : undefined;

    await ensurePatientNotesTab(token, id);
    const note: PatientNote = {
      noteId: `NOTE-${Date.now()}-${Math.floor(Math.random() * 1000)
        .toString()
        .padStart(3, '0')}`,
      patientId: patient.patientId,
      content: trimmed,
      createdAt: new Date().toISOString(),
      authorEmail: user.email,
      authorName: String(payload.authorName || '').trim() || user.name || user.email.split('@')[0],
      authorType,
      authorDoctorId,
    };
    await appendRows(token, id, SHEET_TABS.PATIENT_NOTES, [patientNoteToRow(note)]);
    return { note };
  },

  async deletePatientNote(spreadsheetId: string, noteId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);

    if (role === 'Doctor' && data.settings.allowDoctorNotes === false) {
      throw new GoogleApiError(
        403,
        'Doctor accounts are not allowed to delete notes. Ask an Administrator to enable this in Settings.'
      );
    }

    const target = data.patientNotes.find((n) => n.noteId === noteId.trim());
    if (!target) throw new GoogleApiError(404, 'Note not found.');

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
      deletedBy: user.name || user.email,
    };

    await ensureTrashTab(token, id);
    await appendRows(token, id, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

    const remaining = data.patientNotes.filter((n) => n.noteId !== noteId.trim());
    await ensurePatientNotesTab(token, id);
    await replaceTabRows(token, id, SHEET_TABS.PATIENT_NOTES, 'H', remaining.map(patientNoteToRow));
    return { deletedNoteId: noteId, trashItem };
  },

  async bulkImportPatients(
    spreadsheetId: string,
    records: Array<{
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
    }>
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    if (!Array.isArray(records) || records.length === 0) {
      throw new GoogleApiError(400, 'No valid patient records provided for import.');
    }
    if (records.length > 5000) {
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

    for (const rec of records) {
      const pid = String(rec.patientId || '').trim();
      const name = String(rec.patientName || '').trim();
      if (!pid || !name) {
        skippedCount += 1;
        continue;
      }
      const category = validateCategory(rec.category);
      const status = validatePatientStatus(rec.status || 'Active');
      const key = pid.toUpperCase();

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
          patientId: pid,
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
      await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', working.map(patientToRow));
    } else if (toAppend.length > 0) {
      await appendRows(token, id, SHEET_TABS.PATIENTS, toAppend.map(patientToRow));
    }

    await appendLog(
      token,
      id,
      'INFO',
      'bulkImport',
      `Imported ${importedCount}, updated ${updatedCount}, skipped ${skippedCount} patients.`
    );

    return { importedCount, updatedCount, skippedCount, patients: working };
  },

  async createDoctor(
    spreadsheetId: string,
    payload: { doctorName: string; status: DoctorStatus }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    const doctorName = String(payload.doctorName || '').trim();
    if (!doctorName) throw new GoogleApiError(400, 'Doctor name is required.');

    const doctor: Doctor = {
      doctorId: generateNextDoctorId(data.doctors.map((d) => d.doctorId)),
      doctorName,
      status: payload.status === 'Inactive' ? 'Inactive' : 'Active',
      addedDate: getLocalDateString(new Date(), data.settings.timeZone),
    };

    await appendRows(token, id, SHEET_TABS.DOCTORS, [doctorToRow(doctor)]);
    return { doctor };
  },

  async updateDoctor(
    spreadsheetId: string,
    doctorId: string,
    payload: { doctorName?: string; status?: DoctorStatus }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    const targetId = String(doctorId || '').trim().toUpperCase();
    const idx = data.doctors.findIndex((d) => d.doctorId.trim().toUpperCase() === targetId);
    if (idx === -1) throw new GoogleApiError(404, 'Doctor not found.');

    const existing = data.doctors[idx];
    const doctorName = String(payload.doctorName ?? existing.doctorName).trim();
    if (!doctorName) throw new GoogleApiError(400, 'Doctor name is required.');

    const updated: Doctor = {
      ...existing,
      doctorName,
      status: payload.status === 'Inactive' ? 'Inactive' : 'Active',
    };
    const updatedList = [...data.doctors];
    updatedList[idx] = updated;
    await replaceTabRows(token, id, SHEET_TABS.DOCTORS, 'D', updatedList.map(doctorToRow));
    return { doctor: updated };
  },

  async deleteDoctor(spreadsheetId: string, doctorId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    const targetId = String(doctorId || '').trim().toUpperCase();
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
      deletedBy: user.name || user.email,
    };

    await ensureTrashTab(token, id);
    await appendRows(token, id, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

    const remaining = data.doctors.filter(
      (d) => d.doctorId.trim().toUpperCase() !== targetId
    );
    await replaceTabRows(token, id, SHEET_TABS.DOCTORS, 'D', remaining.map(doctorToRow));
    await appendLog(token, id, 'INFO', 'doctorDelete', `Moved doctor ${target.doctorId} (${target.doctorName}) to Trash.`);
    return { deletedDoctorId: target.doctorId, trashItem };
  },

  async deleteAppointment(spreadsheetId: string, appointmentId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const targetId = String(appointmentId || '').trim().toUpperCase();
    const target = data.appointments.find((a) => a.appointmentId.trim().toUpperCase() === targetId);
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
      deletedBy: user.name || user.email,
    };

    await ensureTrashTab(token, id);
    await appendRows(token, id, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

    const remainingAppts = data.appointments.filter(
      (a) => a.appointmentId.trim().toUpperCase() !== targetId
    );
    await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', remainingAppts.map(appointmentToRow));

    if (archivedNotifs.length > 0) {
      const remainingNotifs = data.notifications.filter(
        (n) => n.appointmentId.trim().toUpperCase() !== targetId
      );
      await replaceTabRows(token, id, SHEET_TABS.NOTIFICATIONS, 'O', remainingNotifs.map(notificationToRow));
    }

    if (target.calendarEventId) {
      await deleteCalendarEvent({
        accessToken: token,
        calendarId: data.settings.calendarId,
        eventId: target.calendarEventId,
      }).catch(() => {});
    }

    return { deletedAppointmentId: target.appointmentId, trashItem };
  },

  async createAppointment(
    spreadsheetId: string,
    payload: {
      patientId: string;
      doctorId: string;
      date: string;
      time: string;
      durationMinutes: number;
      notes: string;
    }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const patientId = String(payload.patientId || '').trim();
    const doctorId = String(payload.doctorId || '').trim();
    const date = String(payload.date || '').trim();
    const time = String(payload.time || '').trim();
    const durationMinutes = Math.max(
      5,
      Math.min(480, parseInt(String(payload.durationMinutes || data.settings.defaultDurationMinutes), 10) || 30)
    );
    const notes = String(payload.notes || '').trim();

    if (!patientId || !doctorId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
      throw new GoogleApiError(400, 'Patient, doctor, valid date (YYYY-MM-DD), and time (HH:mm) are required.');
    }

    const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === patientId.toUpperCase());
    if (!patient) throw new GoogleApiError(404, 'Selected patient not found.');
    const doctor = data.doctors.find((d) => d.doctorId.trim().toUpperCase() === doctorId.toUpperCase());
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

    let calendarWarning: string | null = null;
    try {
      appt.calendarEventId = await createCalendarEvent({
        accessToken: token,
        calendarId: data.settings.calendarId,
        appointment: appt,
        patient,
        timeZone: data.settings.timeZone,
      });
    } catch (err) {
      calendarWarning = err instanceof Error ? err.message : 'Calendar event sync failed';
      await appendLog(token, id, 'WARN', 'calendar', `Event create failed for ${appt.appointmentId}: ${calendarWarning}`);
    }

    await appendRows(token, id, SHEET_TABS.APPOINTMENTS, [appointmentToRow(appt)]);
    return { appointment: appt, calendarWarning };
  },

  async updateAppointment(
    spreadsheetId: string,
    appointmentId: string,
    payload: {
      doctorId?: string;
      date?: string;
      time?: string;
      durationMinutes?: number;
      status?: AppointmentStatus;
      notes?: string;
    }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);

    const targetId = String(appointmentId || '').trim().toUpperCase();
    const idx = data.appointments.findIndex((a) => a.appointmentId.trim().toUpperCase() === targetId);
    if (idx === -1) throw new GoogleApiError(404, 'Appointment not found.');

    const existing = data.appointments[idx];
    const nextStatus = payload.status ? validateAppointmentStatus(payload.status) : existing.status;

    const isScheduleEdit =
      (payload.date && payload.date !== existing.date) ||
      (payload.time && payload.time !== existing.time) ||
      (payload.doctorId && payload.doctorId !== existing.doctorId) ||
      nextStatus === 'Cancelled';
    if (isScheduleEdit && role === 'Doctor') {
      throw new GoogleApiError(403, 'Only Administrator or Reception can reschedule, edit times, or cancel.');
    }

    let doctorId = existing.doctorId;
    let doctorName = existing.doctorName;
    if (payload.doctorId && payload.doctorId !== existing.doctorId) {
      const doc = data.doctors.find(
        (d) => d.doctorId.trim().toUpperCase() === String(payload.doctorId).trim().toUpperCase()
      );
      if (!doc) throw new GoogleApiError(404, 'Selected doctor not found.');
      doctorId = doc.doctorId;
      doctorName = doc.doctorName;
    }

    const date = payload.date ? String(payload.date).trim() : existing.date;
    const time = payload.time ? String(payload.time).trim() : existing.time;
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
        payload.durationMinutes !== undefined
          ? Math.max(5, Math.min(480, parseInt(String(payload.durationMinutes), 10) || existing.durationMinutes))
          : existing.durationMinutes,
      status: nextStatus,
      notes: payload.notes !== undefined ? String(payload.notes).trim() : existing.notes,
      updatedDate: new Date().toISOString(),
    };

    const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === updated.patientId.toUpperCase());
    let calendarWarning: string | null = null;
    try {
      updated.calendarEventId = await updateCalendarEvent({
        accessToken: token,
        calendarId: data.settings.calendarId,
        eventId: updated.calendarEventId,
        appointment: updated,
        patient,
        timeZone: data.settings.timeZone,
      });
    } catch (err) {
      calendarWarning = err instanceof Error ? err.message : 'Calendar update failed';
      await appendLog(token, id, 'WARN', 'calendar', `Event update failed for ${updated.appointmentId}: ${calendarWarning}`);
    }

    const allAppointments = [...data.appointments];
    allAppointments[idx] = updated;
    await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', allAppointments.map(appointmentToRow));
    return { appointment: updated, calendarWarning };
  },

  async rescheduleAppointment(
    spreadsheetId: string,
    appointmentId: string,
    payload: {
      doctorId?: string;
      date: string;
      time: string;
      durationMinutes?: number;
      notes?: string;
    }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const targetId = String(appointmentId || '').trim().toUpperCase();
    const idx = data.appointments.findIndex((a) => a.appointmentId.trim().toUpperCase() === targetId);
    if (idx === -1) throw new GoogleApiError(404, 'Original appointment not found.');

    const orig = data.appointments[idx];
    const date = String(payload.date || '').trim();
    const time = String(payload.time || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
      throw new GoogleApiError(400, 'New valid date and time are required.');
    }

    const doctorId = payload.doctorId ? String(payload.doctorId).trim() : orig.doctorId;
    const doctor = data.doctors.find((d) => d.doctorId.trim().toUpperCase() === doctorId.toUpperCase());
    const doctorName = doctor ? doctor.doctorName : orig.doctorName;
    const nowIso = new Date().toISOString();

    const updatedOriginal: Appointment = { ...orig, status: 'Rescheduled', updatedDate: nowIso };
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
        Math.min(480, parseInt(String(payload.durationMinutes || orig.durationMinutes), 10) || orig.durationMinutes)
      ),
      status: 'Upcoming',
      notes: payload.notes !== undefined ? String(payload.notes).trim() : orig.notes,
      createdDate: nowIso,
      updatedDate: nowIso,
      calendarEventId: '',
      originalAppointmentId: orig.appointmentId,
      reminder24hSent: false,
      reminder1hSent: false,
      missedAlertSent: false,
    };

    const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === orig.patientId.toUpperCase());
    let calendarWarning: string | null = null;
    try {
      if (updatedOriginal.calendarEventId) {
        await updateCalendarEvent({
          accessToken: token,
          calendarId: data.settings.calendarId,
          eventId: updatedOriginal.calendarEventId,
          appointment: updatedOriginal,
          patient,
          timeZone: data.settings.timeZone,
        });
      }
      newAppt.calendarEventId = await createCalendarEvent({
        accessToken: token,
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
    await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', allAppointments.map(appointmentToRow));
    return { originalAppointment: updatedOriginal, newAppointment: newAppt, calendarWarning };
  },

  async checkAlerts(spreadsheetId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);

    const patientsById = new Map(data.patients.map((p) => [p.patientId.trim().toUpperCase(), p]));
    const { newlyMissedAppointments, alertsToCreate } = detectPendingAlerts({
      appointments: data.appointments,
      patientsById,
      existingNotifications: data.notifications,
      settings: data.settings,
      nowMs: Date.now(),
    });

    let updatedAppointments = [...data.appointments];
    const missedIds = new Set(newlyMissedAppointments.map((a) => a.appointmentId));
    const rem24Ids = new Set(alertsToCreate.filter((n) => n.type === 'upcoming_24h').map((n) => n.appointmentId));
    const rem1Ids = new Set(alertsToCreate.filter((n) => n.type === 'upcoming_1h').map((n) => n.appointmentId));
    const missedAlertIds = new Set(alertsToCreate.filter((n) => n.type === 'missed').map((n) => n.appointmentId));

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
      await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', updatedAppointments.map(appointmentToRow));
      for (const missed of newlyMissedAppointments) {
        const updated = updatedAppointments.find((a) => a.appointmentId === missed.appointmentId);
        if (updated?.calendarEventId) {
          await updateCalendarEvent({
            accessToken: token,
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
      await appendRows(token, id, SHEET_TABS.NOTIFICATIONS, alertsToCreate.map(notificationToRow));
    }

    return {
      newlyMissedCount: newlyMissedAppointments.length,
      newAlerts: alertsToCreate,
      appointments: updatedAppointments,
      notifications: [...data.notifications, ...alertsToCreate] as NotificationRecord[],
    };
  },

  async updateNotification(
    spreadsheetId: string,
    notificationId: string,
    payload: { read?: boolean; dismissed?: boolean }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);

    const idx = data.notifications.findIndex((n) => n.notificationId === notificationId.trim());
    if (idx === -1) throw new GoogleApiError(404, 'Notification not found.');

    const updatedList = [...data.notifications];
    updatedList[idx] = {
      ...updatedList[idx],
      read: payload.read !== undefined ? Boolean(payload.read) : updatedList[idx].read,
      dismissed:
        payload.dismissed !== undefined ? Boolean(payload.dismissed) : updatedList[idx].dismissed,
    };

    await replaceTabRows(token, id, SHEET_TABS.NOTIFICATIONS, 'O', updatedList.map(notificationToRow));
    return { notification: updatedList[idx] };
  },

  async markAllNotificationsRead(spreadsheetId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception', 'Doctor']);

    const updatedList = data.notifications.map((n) => ({ ...n, read: true }));
    await replaceTabRows(token, id, SHEET_TABS.NOTIFICATIONS, 'O', updatedList.map(notificationToRow));
    return { notifications: updatedList };
  },

  async syncCalendar(spreadsheetId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const changes = await syncCalendarChanges(
      token,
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
      await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', updatedAppointments.map(appointmentToRow));
    }

    const nextSettings: AppSettings = {
      ...data.settings,
      calendarSyncToken: changes.nextSyncToken,
      lastSyncedAt: new Date().toISOString(),
    };
    await replaceTabRows(token, id, SHEET_TABS.SETTINGS, 'B', settingsToRows(nextSettings));
    return { syncedChanges: syncedCount, settings: nextSettings, appointments: updatedAppointments };
  },

  async updateSettings(spreadsheetId: string, payload: Partial<AppSettings>) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    const next: AppSettings = {
      ...data.settings,
      calendarId: String(payload.calendarId ?? data.settings.calendarId).trim() || 'primary',
      calendarName: String(payload.calendarName ?? data.settings.calendarName).trim() || 'Primary Calendar',
      timeZone: String(payload.timeZone ?? data.settings.timeZone).trim() || 'Asia/Karachi',
      defaultDurationMinutes: Math.max(
        5,
        Math.min(240, parseInt(String(payload.defaultDurationMinutes ?? data.settings.defaultDurationMinutes), 10) || 30)
      ),
      gracePeriodMinutes: Math.max(
        5,
        Math.min(240, parseInt(String(payload.gracePeriodMinutes ?? data.settings.gracePeriodMinutes), 10) || 30)
      ),
      reminder24hEnabled:
        payload.reminder24hEnabled !== undefined ? Boolean(payload.reminder24hEnabled) : data.settings.reminder24hEnabled,
      reminder1hEnabled:
        payload.reminder1hEnabled !== undefined ? Boolean(payload.reminder1hEnabled) : data.settings.reminder1hEnabled,
      reminder15mEnabled:
        payload.reminder15mEnabled !== undefined ? Boolean(payload.reminder15mEnabled) : data.settings.reminder15mEnabled,
      missedAlertsEnabled:
        payload.missedAlertsEnabled !== undefined ? Boolean(payload.missedAlertsEnabled) : data.settings.missedAlertsEnabled,
      browserNotificationsEnabled:
        payload.browserNotificationsEnabled !== undefined
          ? Boolean(payload.browserNotificationsEnabled)
          : data.settings.browserNotificationsEnabled,
      emailNotificationsEnabled:
        payload.emailNotificationsEnabled !== undefined
          ? Boolean(payload.emailNotificationsEnabled)
          : data.settings.emailNotificationsEnabled,
      notificationRecipients: String(
        payload.notificationRecipients ?? data.settings.notificationRecipients
      ).trim(),
      clinicName: String(payload.clinicName ?? data.settings.clinicName).trim() || 'DentaDesk Clinic',
      allowDoctorNotes:
        payload.allowDoctorNotes !== undefined
          ? Boolean(payload.allowDoctorNotes)
          : data.settings.allowDoctorNotes,
      lastSyncedAt: new Date().toISOString(),
    };

    await replaceTabRows(token, id, SHEET_TABS.SETTINGS, 'B', settingsToRows(next));
    return { settings: next };
  },

  async addUser(
    spreadsheetId: string,
    payload: { email: string; name: string; role: UserRole }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    const email = String(payload.email || '').trim().toLowerCase();
    const name = String(payload.name || '').trim();
    const userRole: UserRole =
      payload.role === 'Administrator' || payload.role === 'Doctor' ? payload.role : 'Reception';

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

    await appendRows(token, id, SHEET_TABS.USERS, [userToRow(newUser)]);
    return { user: newUser };
  },

  async updateUser(
    spreadsheetId: string,
    userId: string,
    payload: { name?: string; role?: UserRole; status?: UserAccountStatus }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    const idx = data.users.findIndex((u) => u.userId === userId.trim());
    if (idx === -1) throw new GoogleApiError(404, 'User not found.');

    const existing = data.users[idx];
    const nextRole: UserRole =
      payload.role === 'Administrator' || payload.role === 'Reception' || payload.role === 'Doctor'
        ? payload.role
        : existing.role;
    const nextStatus = payload.status === 'Inactive' ? 'Inactive' : 'Active';

    const updated: UserRecord = {
      ...existing,
      name: String(payload.name ?? existing.name).trim() || existing.name,
      role: nextRole,
      status: nextStatus,
    };
    const updatedList = [...data.users];
    updatedList[idx] = updated;
    await replaceTabRows(token, id, SHEET_TABS.USERS, 'F', updatedList.map(userToRow));
    return { user: updated };
  },

  async createFamily(
    spreadsheetId: string,
    payload: { familyName: string; notes?: string; memberIds?: string[] }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const familyName = String(payload.familyName || '').trim();
    if (!familyName) throw new GoogleApiError(400, 'Family name is required.');

    const family: Family = {
      familyId: generateNextFamilyId(data.families.map((f) => f.familyId)),
      familyName,
      notes: String(payload.notes || '').trim(),
      createdDate: getLocalDateString(new Date(), data.settings.timeZone),
    };

    await ensureFamiliesTab(token, id);
    await appendRows(token, id, SHEET_TABS.FAMILIES, [familyToRow(family)]);

    const memberIds = Array.isArray(payload.memberIds)
      ? payload.memberIds.map((m) => String(m || '').trim().toUpperCase()).filter(Boolean)
      : [];
    let updatedPatients = data.patients;
    if (memberIds.length > 0) {
      const set = new Set(memberIds);
      updatedPatients = data.patients.map((p) =>
        set.has(p.patientId.trim().toUpperCase()) ? { ...p, familyId: family.familyId } : p
      );
      await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', updatedPatients.map(patientToRow));
    }

    return { family, patients: updatedPatients };
  },

  async updateFamily(
    spreadsheetId: string,
    familyId: string,
    payload: { familyName?: string; notes?: string }
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const targetId = String(familyId || '').trim().toUpperCase();
    const idx = data.families.findIndex((f) => f.familyId.trim().toUpperCase() === targetId);
    if (idx === -1) throw new GoogleApiError(404, 'Family not found.');

    const existing = data.families[idx];
    const familyName = String(payload.familyName ?? existing.familyName).trim();
    if (!familyName) throw new GoogleApiError(400, 'Family name is required.');

    const updated: Family = {
      ...existing,
      familyName,
      notes: payload.notes !== undefined ? String(payload.notes || '').trim() : existing.notes,
    };
    const list = [...data.families];
    list[idx] = updated;
    await ensureFamiliesTab(token, id);
    await replaceTabRows(token, id, SHEET_TABS.FAMILIES, 'D', list.map(familyToRow));
    return { family: updated };
  },

  async deleteFamily(spreadsheetId: string, familyId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const targetId = String(familyId || '').trim().toUpperCase();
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
      deletedBy: user.name || user.email,
    };

    await ensureTrashTab(token, id);
    await appendRows(token, id, SHEET_TABS.TRASH, [trashToRow(trashItem)]);

    const remainingFamilies = data.families.filter(
      (f) => f.familyId.trim().toUpperCase() !== targetId
    );
    await ensureFamiliesTab(token, id);
    await replaceTabRows(token, id, SHEET_TABS.FAMILIES, 'D', remainingFamilies.map(familyToRow));

    let updatedPatients = data.patients;
    if (memberIds.length > 0) {
      updatedPatients = data.patients.map((p) =>
        (p.familyId || '').trim().toUpperCase() === targetId ? { ...p, familyId: undefined } : p
      );
      await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', updatedPatients.map(patientToRow));
    }

    return { deletedFamilyId: target.familyId, trashItem, patients: updatedPatients };
  },

  async addFamilyMember(spreadsheetId: string, familyId: string, patientId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const family = data.families.find(
      (f) => f.familyId.trim().toUpperCase() === String(familyId || '').trim().toUpperCase()
    );
    if (!family) throw new GoogleApiError(404, 'Family not found.');

    const idx = data.patients.findIndex(
      (p) => p.patientId.trim().toUpperCase() === String(patientId || '').trim().toUpperCase()
    );
    if (idx === -1) throw new GoogleApiError(404, 'Patient not found.');

    const updated: Patient = {
      ...data.patients[idx],
      familyId: family.familyId,
      updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
    };
    const list = [...data.patients];
    list[idx] = updated;
    await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', list.map(patientToRow));
    return { patient: updated };
  },

  async removeFamilyMember(spreadsheetId: string, _familyId: string, patientId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const idx = data.patients.findIndex(
      (p) => p.patientId.trim().toUpperCase() === String(patientId || '').trim().toUpperCase()
    );
    if (idx === -1) throw new GoogleApiError(404, 'Patient not found.');

    const updated: Patient = {
      ...data.patients[idx],
      familyId: undefined,
      updatedDate: getLocalDateString(new Date(), data.settings.timeZone),
    };
    const list = [...data.patients];
    list[idx] = updated;
    await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', list.map(patientToRow));
    return { patient: updated };
  },

  async restoreTrashItem(spreadsheetId: string, trashId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const item = data.trash.find((t) => t.trashId === trashId.trim());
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
      if (data.patients.some((p) => p.patientId.trim().toUpperCase() === patient.patientId.trim().toUpperCase())) {
        throw new GoogleApiError(409, `Patient ID ${patient.patientId} already exists in active records.`);
      }
      await appendRows(token, id, SHEET_TABS.PATIENTS, [patientToRow(patient)]);

      const archivedAppts: Appointment[] = Array.isArray(payload.appointments) ? payload.appointments : [];
      const existingApptIds = new Set(data.appointments.map((a) => a.appointmentId));
      const toRestoreAppts = archivedAppts.filter((a) => !existingApptIds.has(a.appointmentId));
      for (const appt of toRestoreAppts) {
        if (appt.status === 'Upcoming') {
          try {
            appt.calendarEventId = await createCalendarEvent({
              accessToken: token,
              calendarId: data.settings.calendarId,
              appointment: appt,
              patient,
              timeZone: data.settings.timeZone,
            });
          } catch {
            // Non-fatal
          }
        }
      }
      if (toRestoreAppts.length > 0) {
        await appendRows(token, id, SHEET_TABS.APPOINTMENTS, toRestoreAppts.map(appointmentToRow));
      }

      const archivedNotifs: NotificationRecord[] = Array.isArray(payload.notifications) ? payload.notifications : [];
      if (archivedNotifs.length > 0) {
        const existingNIds = new Set(data.notifications.map((n) => n.notificationId));
        const toRestoreNotifs = archivedNotifs.filter((n) => !existingNIds.has(n.notificationId));
        if (toRestoreNotifs.length > 0) {
          await appendRows(token, id, SHEET_TABS.NOTIFICATIONS, toRestoreNotifs.map(notificationToRow));
        }
      }

      const archivedNotes: PatientNote[] = Array.isArray(payload.notes) ? payload.notes : [];
      if (archivedNotes.length > 0) {
        await ensurePatientNotesTab(token, id);
        const existingNoteIds = new Set(data.patientNotes.map((n) => n.noteId));
        const toRestoreNotes = archivedNotes.filter((n) => !existingNoteIds.has(n.noteId));
        if (toRestoreNotes.length > 0) {
          await appendRows(token, id, SHEET_TABS.PATIENT_NOTES, toRestoreNotes.map(patientNoteToRow));
        }
      }
    } else if (item.itemType === 'doctor') {
      assertRole(role, ['Administrator']);
      const doctor: Doctor | undefined = payload.doctor;
      if (!doctor) throw new GoogleApiError(400, 'Doctor snapshot missing.');
      if (!data.doctors.some((d) => d.doctorId.trim().toUpperCase() === doctor.doctorId.trim().toUpperCase())) {
        await appendRows(token, id, SHEET_TABS.DOCTORS, [doctorToRow(doctor)]);
      }
    } else if (item.itemType === 'appointment') {
      const appt: Appointment | undefined = payload.appointment;
      if (!appt) throw new GoogleApiError(400, 'Appointment snapshot missing.');
      if (!data.appointments.some((a) => a.appointmentId.trim().toUpperCase() === appt.appointmentId.trim().toUpperCase())) {
        if (appt.status === 'Upcoming') {
          try {
            const patient = data.patients.find((p) => p.patientId.trim().toUpperCase() === appt.patientId.trim().toUpperCase());
            appt.calendarEventId = await createCalendarEvent({
              accessToken: token,
              calendarId: data.settings.calendarId,
              appointment: appt,
              patient,
              timeZone: data.settings.timeZone,
            });
          } catch {
            // Non-fatal
          }
        }
        await appendRows(token, id, SHEET_TABS.APPOINTMENTS, [appointmentToRow(appt)]);
      }
      const archivedNotifs: NotificationRecord[] = Array.isArray(payload.notifications) ? payload.notifications : [];
      if (archivedNotifs.length > 0) {
        await appendRows(token, id, SHEET_TABS.NOTIFICATIONS, archivedNotifs.map(notificationToRow));
      }
    } else if (item.itemType === 'note') {
      const note: PatientNote | undefined = payload.note;
      if (!note) throw new GoogleApiError(400, 'Note snapshot missing.');
      await ensurePatientNotesTab(token, id);
      if (!data.patientNotes.some((n) => n.noteId === note.noteId)) {
        await appendRows(token, id, SHEET_TABS.PATIENT_NOTES, [patientNoteToRow(note)]);
      }
    } else if (item.itemType === 'family') {
      const family: Family | undefined = payload.family;
      if (!family) throw new GoogleApiError(400, 'Family snapshot missing.');
      await ensureFamiliesTab(token, id);
      if (!data.families.some((f) => f.familyId.trim().toUpperCase() === family.familyId.trim().toUpperCase())) {
        await appendRows(token, id, SHEET_TABS.FAMILIES, [familyToRow(family)]);
      }
      const memberIds: string[] = Array.isArray(payload.memberIds) ? payload.memberIds : [];
      if (memberIds.length > 0) {
        const set = new Set(memberIds.map((m) => String(m).trim().toUpperCase()));
        const nextPatients = data.patients.map((p) =>
          set.has(p.patientId.trim().toUpperCase()) && !p.familyId ? { ...p, familyId: family.familyId } : p
        );
        await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', nextPatients.map(patientToRow));
      }
    }

    const remainingTrash = data.trash.filter((t) => t.trashId !== trashId.trim());
    await ensureTrashTab(token, id);
    await replaceTabRows(token, id, SHEET_TABS.TRASH, 'H', remainingTrash.map(trashToRow));
    return { restoredTrashId: trashId, restoredType: item.itemType, title: item.title };
  },

  async deleteTrashItemPermanently(spreadsheetId: string, trashId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator', 'Reception']);

    const target = data.trash.find((t) => t.trashId === trashId.trim());
    if (!target) throw new GoogleApiError(404, 'Trash item not found.');
    if (target.itemType === 'doctor' && role !== 'Administrator') {
      throw new GoogleApiError(403, 'Only Administrator can permanently delete doctors.');
    }

    const remaining = data.trash.filter((t) => t.trashId !== trashId.trim());
    await ensureTrashTab(token, id);
    await replaceTabRows(token, id, SHEET_TABS.TRASH, 'H', remaining.map(trashToRow));
    return { permanentlyDeletedId: trashId };
  },

  async emptyTrash(spreadsheetId: string) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    assertRole(role, ['Administrator']);

    await ensureTrashTab(token, id);
    await replaceTabRows(token, id, SHEET_TABS.TRASH, 'H', []);
    return { clearedCount: data.trash.length };
  },

  async saveSheetTab(
    spreadsheetId: string,
    tabName: 'PATIENTS' | 'DOCTORS' | 'APPOINTMENTS',
    rows: any[]
  ) {
    const { token, user } = await getSession();
    const id = assertValidSpreadsheetId(spreadsheetId);
    const data = await readAllClinicData(token, id);
    const role = resolveUserRole(data.users, user.email, data.settings.connectedAccount);
    if (!Array.isArray(rows)) throw new GoogleApiError(400, 'Rows array is required.');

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
        if (seenIds.has(key)) throw new GoogleApiError(400, `Duplicate Patient ID "${patientId}" found.`);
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
      await replaceTabRows(token, id, SHEET_TABS.PATIENTS, 'N', clean.map(patientToRow));
      return { tabName, count: clean.length, patients: clean };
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
      await replaceTabRows(token, id, SHEET_TABS.DOCTORS, 'D', clean.map(doctorToRow));
      return { tabName, count: clean.length, doctors: clean };
    }

    assertRole(role, ['Administrator', 'Reception']);
    const clean: Appointment[] = rows.map((r: any, i: number) => {
      const appointmentId = String(r?.appointmentId || '').trim();
      if (!appointmentId) throw new GoogleApiError(400, `Row ${i + 1}: Appointment ID is required.`);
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
    await replaceTabRows(token, id, SHEET_TABS.APPOINTMENTS, 'Q', clean.map(appointmentToRow));
    return { tabName, count: clean.length, appointments: clean };
  },
};
