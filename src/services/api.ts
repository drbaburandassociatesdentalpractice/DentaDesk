import type {
  Appointment,
  AppointmentStatus,
  AppSettings,
  ClinicDataBundle,
  Doctor,
  DoctorStatus,
  NotificationRecord,
  Patient,
  PatientCategory,
  PatientStatus,
  UserAccountStatus,
  UserRecord,
  UserRole,
} from '../types';
import { getAccessToken } from './auth';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  spreadsheetId?: string
): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    throw new ApiError(401, 'Please sign in with Google to continue.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError(0, 'You are offline. Changes cannot be saved until connection is restored.');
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
    return apiFetch<{
      user: { email: string; name: string; picture?: string };
      spreadsheet: { id: string; name: string } | null;
      calendars: CalendarOption[];
    }>(`/api/workspace/bootstrap${q}`);
  },

  initSpreadsheet(params: { spreadsheetId?: string; timeZone: string }) {
    return apiFetch<ClinicDataBundle>('/api/workspace/init-spreadsheet', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  fetchAllData(spreadsheetId: string) {
    return apiFetch<ClinicDataBundle>('/api/clinic/data', {}, spreadsheetId);
  },

  listDriveSpreadsheets(query?: string) {
    const q = query ? `?q=${encodeURIComponent(query)}` : '';
    return apiFetch<{ files: DriveSpreadsheetItem[] }>(`/api/drive/spreadsheets${q}`);
  },

  getSpreadsheetTabs(spreadsheetId: string) {
    return apiFetch<{ spreadsheetId: string; title: string; tabs: string[] }>(
      `/api/drive/spreadsheets/${encodeURIComponent(spreadsheetId)}/tabs`
    );
  },

  readSpreadsheetTabValues(spreadsheetId: string, tab: string) {
    return apiFetch<{ values: string[][] }>(
      `/api/drive/spreadsheets/${encodeURIComponent(spreadsheetId)}/values?tab=${encodeURIComponent(tab)}`
    );
  },

  listCalendars() {
    return apiFetch<{ calendars: CalendarOption[] }>('/api/calendar/list');
  },

  createPatient(
    spreadsheetId: string,
    payload: {
      patientId?: string;
      patientName: string;
      category: PatientCategory;
      phone1: string;
      phone2: string;
      phone3: string;
      additionalPhones: string;
      status: PatientStatus;
    }
  ) {
    return apiFetch<{ patient: Patient }>(
      '/api/patients',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  updatePatient(
    spreadsheetId: string,
    patientId: string,
    payload: Partial<Omit<Patient, 'patientId' | 'addedDate' | 'updatedDate'>>
  ) {
    return apiFetch<{ patient: Patient }>(
      `/api/patients/${encodeURIComponent(patientId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  bulkImportPatients(
    spreadsheetId: string,
    records: Array<{
      patientId: string;
      patientName: string;
      category: PatientCategory;
      phone1: string;
      phone2: string;
      phone3: string;
      additionalPhones: string;
      status: PatientStatus;
      action: 'import' | 'update';
    }>
  ) {
    return apiFetch<{
      importedCount: number;
      updatedCount: number;
      skippedCount: number;
      patients: Patient[];
    }>(
      '/api/patients/bulk-import',
      { method: 'POST', body: JSON.stringify({ records }) },
      spreadsheetId
    );
  },

  createDoctor(spreadsheetId: string, payload: { doctorName: string; status: DoctorStatus }) {
    return apiFetch<{ doctor: Doctor }>(
      '/api/doctors',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  updateDoctor(
    spreadsheetId: string,
    doctorId: string,
    payload: { doctorName?: string; status?: DoctorStatus }
  ) {
    return apiFetch<{ doctor: Doctor }>(
      `/api/doctors/${encodeURIComponent(doctorId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId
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
    return apiFetch<{ appointment: Appointment; calendarWarning: string | null }>(
      '/api/appointments',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId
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
    return apiFetch<{ appointment: Appointment; calendarWarning: string | null }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId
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
    return apiFetch<{
      originalAppointment: Appointment;
      newAppointment: Appointment;
      calendarWarning: string | null;
    }>(
      `/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  checkAlerts(spreadsheetId: string) {
    return apiFetch<{
      newlyMissedCount: number;
      newAlerts: NotificationRecord[];
      appointments: Appointment[];
      notifications: NotificationRecord[];
    }>('/api/alerts/check', { method: 'POST', body: JSON.stringify({}) }, spreadsheetId);
  },

  updateNotification(
    spreadsheetId: string,
    notificationId: string,
    payload: { read?: boolean; dismissed?: boolean }
  ) {
    return apiFetch<{ notification: NotificationRecord }>(
      `/api/notifications/${encodeURIComponent(notificationId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  markAllNotificationsRead(spreadsheetId: string) {
    return apiFetch<{ notifications: NotificationRecord[] }>(
      '/api/notifications/mark-all-read',
      { method: 'POST', body: JSON.stringify({}) },
      spreadsheetId
    );
  },

  syncCalendar(spreadsheetId: string) {
    return apiFetch<{
      syncedChanges: number;
      settings: AppSettings;
      appointments: Appointment[];
    }>('/api/calendar/sync', { method: 'POST', body: JSON.stringify({}) }, spreadsheetId);
  },

  updateSettings(spreadsheetId: string, payload: Partial<AppSettings>) {
    return apiFetch<{ settings: AppSettings }>(
      '/api/settings',
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  addUser(
    spreadsheetId: string,
    payload: { email: string; name: string; role: UserRole }
  ) {
    return apiFetch<{ user: UserRecord }>(
      '/api/users',
      { method: 'POST', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },

  updateUser(
    spreadsheetId: string,
    userId: string,
    payload: { name?: string; role?: UserRole; status?: UserAccountStatus }
  ) {
    return apiFetch<{ user: UserRecord }>(
      `/api/users/${encodeURIComponent(userId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      spreadsheetId
    );
  },
};
