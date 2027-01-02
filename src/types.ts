export type PatientCategory = 'Ortho' | 'General' | 'Aligner';
export type PatientStatus = 'Active' | 'Inactive';
export type AppointmentStatus =
  | 'Upcoming'
  | 'Completed'
  | 'Missed'
  | 'Cancelled'
  | 'Rescheduled';
export type DoctorStatus = 'Active' | 'Inactive';
export type UserRole = 'Administrator' | 'Reception' | 'Doctor';
export type UserAccountStatus = 'Active' | 'Inactive';

export type NotificationType = 'upcoming_24h' | 'upcoming_1h' | 'upcoming_15m' | 'missed';

export interface Patient {
  patientId: string;
  familyId?: string; // Optional link to FAMILIES sheet tab
  patientName: string;
  category: PatientCategory;
  phone1: string;
  phone2: string;
  phone3: string;
  additionalPhones: string; // Stored under "Other Phone Number" sheet column
  emailAddress?: string;
  dob?: string; // YYYY-MM-DD (optional date of birth)
  address?: string;
  status: PatientStatus;
  addedDate: string;
  updatedDate: string;
}

export interface Family {
  familyId: string;
  familyName: string;
  notes: string;
  createdDate: string;
}

export type TrashItemType = 'patient' | 'doctor' | 'appointment' | 'note' | 'family';

export interface TrashRecord {
  trashId: string;
  itemType: TrashItemType;
  originalId: string;
  title: string;
  summary: string;
  payloadJson: string;
  deletedAt: string;
  deletedBy: string;
}

export interface Doctor {
  doctorId: string;
  doctorName: string;
  status: DoctorStatus;
  addedDate: string;
}

export interface Appointment {
  appointmentId: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm (24h)
  durationMinutes: number;
  status: AppointmentStatus;
  notes: string;
  createdDate: string;
  updatedDate: string;
  calendarEventId: string;
  originalAppointmentId: string;
  reminder24hSent: boolean;
  reminder1hSent: boolean;
  missedAlertSent: boolean;
}

export interface NotificationRecord {
  notificationId: string;
  type: NotificationType;
  appointmentId: string;
  patientId: string;
  patientName: string;
  category: PatientCategory;
  phone: string;
  doctorName: string;
  scheduledDate: string;
  scheduledTime: string;
  message: string;
  createdAt: string;
  read: boolean;
  dismissed: boolean;
  channel: string;
}

export interface UserRecord {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserAccountStatus;
  addedDate: string;
}

export interface AppSettings {
  spreadsheetId: string;
  spreadsheetName: string;
  calendarId: string;
  calendarName: string;
  connectedAccount: string;
  timeZone: string;
  defaultDurationMinutes: number;
  gracePeriodMinutes: number;
  reminder24hEnabled: boolean;
  reminder1hEnabled: boolean;
  reminder15mEnabled: boolean;
  missedAlertsEnabled: boolean;
  browserNotificationsEnabled: boolean;
  emailNotificationsEnabled: boolean;
  notificationRecipients: string; // comma-separated emails
  calendarSyncToken: string;
  lastSyncedAt: string;
  clinicName: string;
  allowDoctorNotes: boolean;
}

export interface SyncLogEntry {
  timestamp: string;
  source: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
}

export interface PatientNote {
  noteId: string;
  patientId: string;
  content: string;
  createdAt: string; // ISO timestamp
  authorEmail: string;
  authorName: string;
  authorType?: 'staff' | 'doctor';
  authorDoctorId?: string;
}

export type VisitInactivityFilter =
  | 'all'
  | 'never'
  | 'day'
  | 'week'
  | 'month'
  | 'quarter'
  | 'year';

export interface ClinicDataBundle {
  patients: Patient[];
  appointments: Appointment[];
  doctors: Doctor[];
  notifications: NotificationRecord[];
  users: UserRecord[];
  patientNotes: PatientNote[];
  families: Family[];
  trash: TrashRecord[];
  settings: AppSettings;
  logs: SyncLogEntry[];
  currentUserRole: UserRole;
}

export interface PatientStats {
  lastVisit: Appointment | null;
  nextAppointment: Appointment | null;
  totalAppointments: number;
  missedAppointments: number;
}

export type DuplicateResolution = 'skip' | 'update' | 'review';
export type RowAction = 'import' | 'update' | 'skip';

export type ImportFieldKey =
  | 'patientId'
  | 'patientName'
  | 'category'
  | 'status'
  | 'phone1'
  | 'phone2'
  | 'phone3'
  | 'additionalPhones'
  | 'emailAddress'
  | 'addedDate'
  | 'updatedDate'
  | 'address'
  | 'dob';

export type ImportColumnMapping = Record<ImportFieldKey, string>;

export interface RawImportRow {
  rowIndex: number; // 1-based row number in uploaded sheet
  raw: Record<string, string>;
}

export interface ValidatedImportRow {
  rowIndex: number;
  originalPatientId: string;
  resolvedPatientId: string;
  idWasGenerated: boolean;
  idWasPrefixed: boolean;
  patientName: string;
  rawCategory: string;
  category: PatientCategory | null;
  phone1: string;
  phone2: string;
  phone3: string;
  additionalPhones: string;
  emailAddress: string;
  dob: string;
  address: string;
  addedDate: string;
  updatedDate: string;
  rawStatus: string;
  status: PatientStatus;
  errors: string[];
  warnings: string[];
  isDuplicateId: boolean;
  isDuplicateInFile: boolean;
  possibleDuplicateNamePhone: string | null;
  action: RowAction;
  raw: Record<string, string>;
}

export interface ImportSummary {
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
  toImport: number;
  toUpdate: number;
  toSkip: number;
}

export interface MissingIdSummary {
  prefix: string;
  padWidth: number;
  minNumber: number;
  maxNumber: number;
  rangeStart: number;
  totalMissing: number;
  missingNumbers: number[];
  missingIds: string[];
  missingRanges: string[];
}

export type PageRoute =
  | 'dashboard'
  | 'patients'
  | 'families'
  | 'appointments'
  | 'doctors'
  | 'notifications'
  | 'trash'
  | 'settings';
