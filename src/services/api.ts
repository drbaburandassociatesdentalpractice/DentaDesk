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
  TrashItemType,
  TrashRecord,
  UserAccountStatus,
  UserRecord,
  UserRole,
} from '../types';
import { GoogleApiError } from '../../server/googleWorkspace';
import { getAccessToken } from './auth';
import { directWorkspaceApi } from './workspaceDirect';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Tracks whether the hosting environment lacks /api/* backend routes (e.g. static Vercel deploy).
let useDirectWorkspace = false;

async function withFallback<T>(
  path: string,
  options: RequestInit,
  spreadsheetId: string | undefined,
  fallback: () => Promise<T>
): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    throw new ApiError(401, 'Please sign in with Google to continue.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(0, 'You are offline. Changes cannot be saved until connection is restored.');
  }

  if (useDirectWorkspace) {
    try {
      return await fallback();
    } catch (err) {
      if (err instanceof GoogleApiError) {
        throw new ApiError(err.status, err.message);
      }
      throw err;
    }
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (spreadsheetId) {
    headers['X-Spreadsheet-Id'] = spreadsheetId;
  }

  const res = await fetch(path, { ...options, headers });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  // Only fall back to direct Google Workspace API when the host itself returns a non-JSON 404
  // (meaning no /api/* serverless handler is deployed on this host), never for real Express errors.
  if (res.status === 404 && !json?.error) {
    useDirectWorkspace = true;
    try {
      return await fallback();
    } catch (err) {
      if (err instanceof GoogleApiError) {
        throw new ApiError(err.status, err.message);
      }
      throw err;
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, json?.error || `Request failed (${res.status})`);
  }
  return json as T;
}

export interface CalendarOption {
  id: string;
  summary: string;
  primary?: boolean;
  timeZone?: string;
}

export interface DriveSpreadsheetItem {
  id: string;
  name: string;
  modifiedTime: string;
}

export const clinicApi = {
  bootstrap(spreadsheetId?: string) {
    const q = spreadsheetId ? `?spreadsheetId=${encodeURIComponent(spreadsheetId)}` : '';
    return withFallback<{
      user: { email: string; name: string; picture?: string };
      spreadsheet: { id: string; name: string } | null;
      calendars: CalendarOption[];
    }>(`/api/workspace/bootstrap${q}`, {}, undefined, () =>
      directWorkspaceApi.bootstrap(spreadsheetId)
    );
  },

  initSpreadsheet(params: { spreadsheetId?: string; timeZone: string }) {
    return withFallback<ClinicDataBundle>(
      '/api/workspace/init-spreadsheet',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      undefined,
      () => directWorkspaceApi.initSpreadsheet(params)
    );
  },

  fetchAllData(spreadsheetId: string) {
    return withFallback<ClinicDataBundle>('/api/clinic/data', {}, spreadsheetId, () =>
      directWorkspaceApi.fetchAllData(spreadsheetId)
    );
  },

  listDriveSpreadsheets(query?: string) {
    const q = query ? `?q=${encodeURIComponent(query)}` : '';
    return withFallback<{ files: DriveSpreadsheetItem[] }>(
      `/api/drive/spreadsheets${q}`,
      {},
      undefined,
      () => directWorkspaceApi.listDriveSpreadsheets(query)
    );
  },

  getSpreadsheetTabs(spreadsheetId: string) {
    return withFallback<{ spreadsheetId: string; title: string; tabs: string[] }>(
      `/api/drive/spreadsheets/${encodeURIComponent(spreadsheetId)}/tabs`,
      {},
      undefined,
      () => directWorkspaceApi.getSpreadsheetTabs(spreadsheetId)
    );
  },

  readSpreadsheetTabValues(spreadsheetId: string, tab: string) {
    return withFallback<{ values: string[][] }>(
      `/api/drive/spreadsheets/${encodeURIComponent(spreadsheetId)}/values?tab=${encodeURIComponent(tab)}`,
      {},
      undefined,
      () => directWorkspaceApi.readSpreadsheetTabValues(spreadsheetId, tab)
    );
  },

  listCalendars() {
    return withFallback<{ calendars: CalendarOption[] }>('/api/calendar/list', {}, undefined, () =>
      directWorkspaceApi.listCalendars()
    );
  },

  createPatient(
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
    return withFallback<{ patient: Patient }>(
      '/api/patients',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.createPatient(spreadsheetId, payload)
    );
  },

  updatePatient(
    spreadsheetId: string,
    patientId: string,
    payload: Partial<Omit<Patient, 'patientId' | 'addedDate' | 'updatedDate'>>
  ) {
    return withFallback<{ patient: Patient }>(
      `/api/patients/${encodeURIComponent(patientId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updatePatient(spreadsheetId, patientId, payload)
    );
  },

  deletePatient(spreadsheetId: string, patientId: string, deleteAppointments = true) {
    return withFallback<{
      deletedPatientId: string;
      deletedAppointmentsCount: number;
      trashItem: TrashRecord;
    }>(
      `/api/patients/${encodeURIComponent(patientId)}?deleteAppointments=${deleteAppointments ? 'true' : 'false'}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.deletePatient(spreadsheetId, patientId, deleteAppointments)
    );
  },

  addPatientNote(
    spreadsheetId: string,
    patientId: string,
    payload: {
      content: string;
      authorType?: 'staff' | 'doctor';
      authorName?: string;
      authorDoctorId?: string;
    }
  ) {
    return withFallback<{ note: PatientNote }>(
      `/api/patients/${encodeURIComponent(patientId)}/notes`,
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.addPatientNote(spreadsheetId, patientId, payload)
    );
  },

  deletePatientNote(spreadsheetId: string, patientId: string, noteId: string) {
    return withFallback<{ deletedNoteId: string; trashItem: TrashRecord }>(
      `/api/patients/${encodeURIComponent(patientId)}/notes/${encodeURIComponent(noteId)}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.deletePatientNote(spreadsheetId, noteId)
    );
  },

  bulkImportPatients(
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
    return withFallback<{
      importedCount: number;
      updatedCount: number;
      skippedCount: number;
      patients: Patient[];
    }>(
      '/api/patients/bulk-import',
      { method: 'POST', body: JSON.stringify({ records }) },
      spreadsheetId,
      () => directWorkspaceApi.bulkImportPatients(spreadsheetId, records)
    );
  },

  createDoctor(spreadsheetId: string, payload: { doctorName: string; status: DoctorStatus }) {
    return withFallback<{ doctor: Doctor }>(
      '/api/doctors',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.createDoctor(spreadsheetId, payload)
    );
  },

  updateDoctor(
    spreadsheetId: string,
    doctorId: string,
    payload: { doctorName?: string; status?: DoctorStatus }
  ) {
    return withFallback<{ doctor: Doctor }>(
      `/api/doctors/${encodeURIComponent(doctorId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updateDoctor(spreadsheetId, doctorId, payload)
    );
  },

  deleteDoctor(spreadsheetId: string, doctorId: string) {
    return withFallback<{ deletedDoctorId: string; trashItem: TrashRecord }>(
      `/api/doctors/${encodeURIComponent(doctorId)}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.deleteDoctor(spreadsheetId, doctorId)
    );
  },

  deleteAppointment(spreadsheetId: string, appointmentId: string) {
    return withFallback<{ deletedAppointmentId: string; trashItem: TrashRecord }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.deleteAppointment(spreadsheetId, appointmentId)
    );
  },

  createAppointment(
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
    return withFallback<{ appointment: Appointment; calendarWarning: string | null }>(
      '/api/appointments',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.createAppointment(spreadsheetId, payload)
    );
  },

  updateAppointment(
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
    return withFallback<{ appointment: Appointment; calendarWarning: string | null }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updateAppointment(spreadsheetId, appointmentId, payload)
    );
  },

  rescheduleAppointment(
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
    return withFallback<{
      originalAppointment: Appointment;
      newAppointment: Appointment;
      calendarWarning: string | null;
    }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.rescheduleAppointment(spreadsheetId, appointmentId, payload)
    );
  },

  checkAlerts(spreadsheetId: string) {
    return withFallback<{
      newlyMissedCount: number;
      newAlerts: NotificationRecord[];
      appointments: Appointment[];
      notifications: NotificationRecord[];
    }>(
      '/api/alerts/check',
      { method: 'POST', body: JSON.stringify({}) },
      spreadsheetId,
      () => directWorkspaceApi.checkAlerts(spreadsheetId)
    );
  },

  updateNotification(
    spreadsheetId: string,
    notificationId: string,
    payload: { read?: boolean; dismissed?: boolean }
  ) {
    return withFallback<{ notification: NotificationRecord }>(
      `/api/notifications/${encodeURIComponent(notificationId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updateNotification(spreadsheetId, notificationId, payload)
    );
  },

  markAllNotificationsRead(spreadsheetId: string) {
    return withFallback<{ notifications: NotificationRecord[] }>(
      '/api/notifications/mark-all-read',
      { method: 'POST', body: JSON.stringify({}) },
      spreadsheetId,
      () => directWorkspaceApi.markAllNotificationsRead(spreadsheetId)
    );
  },

  syncCalendar(spreadsheetId: string) {
    return withFallback<{
      syncedChanges: number;
      settings: AppSettings;
      appointments: Appointment[];
    }>(
      '/api/calendar/sync',
      { method: 'POST', body: JSON.stringify({}) },
      spreadsheetId,
      () => directWorkspaceApi.syncCalendar(spreadsheetId)
    );
  },

  updateSettings(spreadsheetId: string, payload: Partial<AppSettings>) {
    return withFallback<{ settings: AppSettings }>(
      '/api/settings',
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updateSettings(spreadsheetId, payload)
    );
  },

  addUser(
    spreadsheetId: string,
    payload: { email: string; name: string; role: UserRole }
  ) {
    return withFallback<{ user: UserRecord }>(
      '/api/users',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.addUser(spreadsheetId, payload)
    );
  },

  updateUser(
    spreadsheetId: string,
    userId: string,
    payload: { name?: string; role?: UserRole; status?: UserAccountStatus }
  ) {
    return withFallback<{ user: UserRecord }>(
      `/api/users/${encodeURIComponent(userId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updateUser(spreadsheetId, userId, payload)
    );
  },

  createFamily(
    spreadsheetId: string,
    payload: { familyName: string; notes?: string; memberIds?: string[] }
  ) {
    return withFallback<{ family: Family; patients: Patient[] }>(
      '/api/families',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.createFamily(spreadsheetId, payload)
    );
  },

  updateFamily(
    spreadsheetId: string,
    familyId: string,
    payload: { familyName?: string; notes?: string }
  ) {
    return withFallback<{ family: Family }>(
      `/api/families/${encodeURIComponent(familyId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId,
      () => directWorkspaceApi.updateFamily(spreadsheetId, familyId, payload)
    );
  },

  deleteFamily(spreadsheetId: string, familyId: string) {
    return withFallback<{
      deletedFamilyId: string;
      trashItem: TrashRecord;
      patients: Patient[];
    }>(
      `/api/families/${encodeURIComponent(familyId)}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.deleteFamily(spreadsheetId, familyId)
    );
  },

  addFamilyMember(spreadsheetId: string, familyId: string, patientId: string) {
    return withFallback<{ patient: Patient }>(
      `/api/families/${encodeURIComponent(familyId)}/members`,
      { method: 'POST', body: JSON.stringify({ patientId }) },
      spreadsheetId,
      () => directWorkspaceApi.addFamilyMember(spreadsheetId, familyId, patientId)
    );
  },

  removeFamilyMember(spreadsheetId: string, familyId: string, patientId: string) {
    return withFallback<{ patient: Patient }>(
      `/api/families/${encodeURIComponent(familyId)}/members/${encodeURIComponent(patientId)}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.removeFamilyMember(spreadsheetId, familyId, patientId)
    );
  },

  restoreTrashItem(spreadsheetId: string, trashId: string) {
    return withFallback<{ restoredTrashId: string; restoredType: TrashItemType; title: string }>(
      `/api/trash/${encodeURIComponent(trashId)}/restore`,
      { method: 'POST', body: JSON.stringify({}) },
      spreadsheetId,
      () => directWorkspaceApi.restoreTrashItem(spreadsheetId, trashId)
    );
  },

  deleteTrashItemPermanently(spreadsheetId: string, trashId: string) {
    return withFallback<{ permanentlyDeletedId: string }>(
      `/api/trash/${encodeURIComponent(trashId)}`,
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.deleteTrashItemPermanently(spreadsheetId, trashId)
    );
  },

  emptyTrash(spreadsheetId: string) {
    return withFallback<{ clearedCount: number }>(
      '/api/trash',
      { method: 'DELETE' },
      spreadsheetId,
      () => directWorkspaceApi.emptyTrash(spreadsheetId)
    );
  },

  saveSheetTab(
    spreadsheetId: string,
    tabName: 'PATIENTS' | 'DOCTORS' | 'APPOINTMENTS',
    rows: any[]
  ) {
    return withFallback<{
      tabName: string;
      count: number;
      patients?: Patient[];
      doctors?: Doctor[];
      appointments?: Appointment[];
    }>(
      `/api/sheet/${tabName}`,
      { method: 'PUT', body: JSON.stringify({ rows }) },
      spreadsheetId,
      () => directWorkspaceApi.saveSheetTab(spreadsheetId, tabName, rows)
    );
  },
};
