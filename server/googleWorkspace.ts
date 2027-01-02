import type {
  Appointment,
  AppointmentStatus,
  AppSettings,
  Doctor,
  DoctorStatus,
  Family,
  NotificationRecord,
  NotificationType,
  Patient,
  PatientCategory,
  PatientNote,
  PatientStatus,
  SyncLogEntry,
  TrashItemType,
  TrashRecord,
  UserAccountStatus,
  UserRecord,
  UserRole,
} from '../src/types';
import {
  buildCalendarEventDescription,
  buildCalendarEventTitle,
  zonedDateTimeToUtcMs,
} from '../src/utils/appointmentLogic';

export const SPREADSHEET_TITLE = 'PATIENT MANAGEMENT SYSTEM';

export const SHEET_TABS = {
  PATIENTS: 'PATIENTS',
  APPOINTMENTS: 'APPOINTMENTS',
  DOCTORS: 'DOCTORS',
  SETTINGS: 'SETTINGS',
  NOTIFICATIONS: 'NOTIFICATIONS',
  USERS: 'USERS',
  LOGS: 'LOGS',
  PATIENT_NOTES: 'PATIENT_NOTES',
  FAMILIES: 'FAMILIES',
  TRASH: 'TRASH',
} as const;

export const HEADERS = {
  PATIENTS: [
    'Patient ID',
    'Patient Name',
    'Category',
    'Status',
    'Phone 1',
    'Phone 2',
    'Phone 3',
    'Other Phone Number',
    'Email Address',
    'Added Date',
    'Updated Date',
    'Address',
    'DOB',
    'Family ID',
  ],
  APPOINTMENTS: [
    'Appointment ID',
    'Patient ID',
    'Patient Name',
    'Doctor ID',
    'Doctor Name',
    'Appointment Date',
    'Appointment Time',
    'Duration',
    'Status',
    'Notes',
    'Created Date',
    'Updated Date',
    'Calendar Event ID',
    'Original Appointment ID',
    'Reminder 24h Sent',
    'Reminder 1h Sent',
    'Missed Alert Sent',
  ],
  DOCTORS: ['Doctor ID', 'Doctor Name', 'Status', 'Added Date'],
  SETTINGS: ['Key', 'Value'],
  NOTIFICATIONS: [
    'Notification ID',
    'Type',
    'Appointment ID',
    'Patient ID',
    'Patient Name',
    'Category',
    'Phone',
    'Doctor Name',
    'Scheduled Date',
    'Scheduled Time',
    'Message',
    'Created At',
    'Read',
    'Dismissed',
    'Channel',
  ],
  USERS: ['User ID', 'Email', 'Name', 'Role', 'Status', 'Added Date'],
  LOGS: ['Timestamp', 'Source', 'Level', 'Message'],
  PATIENT_NOTES: [
    'Note ID',
    'Patient ID',
    'Content',
    'Created At',
    'Author Email',
    'Author Name',
    'Author Type',
    'Doctor ID',
  ],
  FAMILIES: ['Family ID', 'Family Name', 'Notes', 'Created Date'],
  TRASH: [
    'Trash ID',
    'Item Type',
    'Original ID',
    'Title',
    'Summary',
    'Payload JSON',
    'Deleted At',
    'Deleted By',
  ],
} as const;

export class GoogleApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function googleFetch<T = any>(
  url: string,
  accessToken: string,
  options: RequestInit = {},
  retries = 2
): Promise<T> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    if (res.status === 204) {
      return undefined as T;
    }

    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (res.ok) {
      return json as T;
    }

    const retryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
    if (retryable && attempt < retries) {
      await sleep(400 * Math.pow(2, attempt));
      continue;
    }

    const message =
      json?.error?.message ||
      json?.error_description ||
      `Google API request failed with status ${res.status}`;
    const code = json?.error?.status || undefined;
    throw new GoogleApiError(res.status, message, code);
  }
  throw new GoogleApiError(500, 'Google API request exhausted retries');
}

export interface VerifiedGoogleUser {
  email: string;
  name: string;
  picture?: string;
}

export async function verifyGoogleAccessToken(accessToken: string): Promise<VerifiedGoogleUser> {
  const info = await googleFetch<{
    email?: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
  }>('https://www.googleapis.com/oauth2/v3/userinfo', accessToken, {}, 1);

  if (!info?.email) {
    throw new GoogleApiError(401, 'Invalid Google access token (missing email)');
  }
  return {
    email: info.email.toLowerCase(),
    name: info.name || info.email.split('@')[0],
    picture: info.picture,
  };
}

export interface DriveSpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime: string;
}

export async function listDriveSpreadsheets(
  accessToken: string,
  nameContains?: string
): Promise<DriveSpreadsheetSummary[]> {
  const qParts = [
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
    'trashed = false',
  ];
  if (nameContains && nameContains.trim()) {
    const escaped = nameContains.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    qParts.push(`name contains '${escaped}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: '50',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime)',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const res = await googleFetch<{ files?: DriveSpreadsheetSummary[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return res.files || [];
}

const REQUIRED_SCHEMA_TABS = [
  SHEET_TABS.PATIENTS,
  SHEET_TABS.APPOINTMENTS,
  SHEET_TABS.DOCTORS,
  SHEET_TABS.SETTINGS,
];

export async function findPrimaryClinicSpreadsheet(
  accessToken: string
): Promise<DriveSpreadsheetSummary | null> {
  // 1. Prefer exact title match (most recently modified first)
  const namedMatches = await listDriveSpreadsheets(accessToken, SPREADSHEET_TITLE);
  const exact = namedMatches.find((f) => f.name.trim().toUpperCase() === SPREADSHEET_TITLE);
  if (exact) return exact;

  // 2. Fallback to partial title match containing "PATIENT MANAGEMENT SYSTEM"
  if (namedMatches.length > 0) return namedMatches[0];

  // 3. Fallback to scanning the user's most recently modified spreadsheets for DentaDesk tabs
  const recent = await listDriveSpreadsheets(accessToken);
  const candidates = recent.slice(0, 8);
  for (const file of candidates) {
    try {
      const meta = await getSpreadsheetMetadata(accessToken, file.id);
      const tabSet = new Set(meta.sheets.map((s) => s.properties.title.trim().toUpperCase()));
      if (REQUIRED_SCHEMA_TABS.every((tab) => tabSet.has(tab))) {
        return file;
      }
    } catch {
      // Skip spreadsheets the user cannot inspect
    }
  }

  return null;
}

export async function getSpreadsheetMetadata(accessToken: string, spreadsheetId: string) {
  return googleFetch<{
    spreadsheetId: string;
    properties: { title: string; timeZone?: string };
    sheets: Array<{ properties: { sheetId: number; title: string; index: number } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties(title,timeZone),sheets.properties(sheetId,title,index)`,
    accessToken
  );
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  range: string
): Promise<string[][]> {
  const res = await googleFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );
  return res.values || [];
}

export async function createClinicSpreadsheet(
  accessToken: string,
  owner: VerifiedGoogleUser,
  timeZone: string
): Promise<{ spreadsheetId: string; spreadsheetName: string }> {
  const body = {
    properties: {
      title: SPREADSHEET_TITLE,
      timeZone: timeZone || 'Asia/Karachi',
    },
    sheets: Object.values(SHEET_TABS).map((title, index) => ({
      properties: {
        title,
        index,
        gridProperties: {
          frozenRowCount: 1,
        },
      },
    })),
  };

  const created = await googleFetch<{
    spreadsheetId: string;
    properties: { title: string };
    sheets: Array<{ properties: { sheetId: number; title: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify(body),
  });

  const spreadsheetId = created.spreadsheetId;
  await ensureClinicSchema(accessToken, spreadsheetId, owner, timeZone);

  return {
    spreadsheetId,
    spreadsheetName: created.properties.title || SPREADSHEET_TITLE,
  };
}

export async function ensureClinicSchema(
  accessToken: string,
  spreadsheetId: string,
  owner: VerifiedGoogleUser,
  defaultTimeZone: string
): Promise<void> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const existingTabs = new Map<string, number>();
  for (const s of meta.sheets) {
    existingTabs.set(s.properties.title, s.properties.sheetId);
  }

  // Create any missing required tabs
  const addRequests: any[] = [];
  for (const tab of Object.values(SHEET_TABS)) {
    if (!existingTabs.has(tab)) {
      addRequests.push({
        addSheet: {
          properties: {
            title: tab,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      });
    }
  }

  if (addRequests.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      { method: 'POST', body: JSON.stringify({ requests: addRequests }) }
    );
  }

  // Refresh sheet IDs after adding tabs
  const updatedMeta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const patientsSheetId = updatedMeta.sheets.find(
    (s) => s.properties.title === SHEET_TABS.PATIENTS
  )?.properties.sheetId;

  // Read row 1 of every tab to only write headers if blank
  const ranges = Object.values(SHEET_TABS).map((tab) => `'${tab}'!A1:Q2`);
  const batchRes = await googleFetch<{ valueRanges?: Array<{ values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${ranges
      .map((r) => `ranges=${encodeURIComponent(r)}`)
      .join('&')}`,
    accessToken
  );

  const headerData: Array<{ range: string; values: string[][] }> = [];
  const tabs = Object.values(SHEET_TABS);
  for (let idx = 0; idx < tabs.length; idx++) {
    const tab = tabs[idx];
    const vals = batchRes.valueRanges?.[idx]?.values || [];
    if (vals.length === 0 || (vals[0] || []).length === 0) {
      headerData.push({
        range: `'${tab}'!A1`,
        values: [[...HEADERS[tab]]],
      });
    } else if (tab === SHEET_TABS.PATIENTS) {
      const headerRow = vals[0] || [];
      if (isLegacyPatientsHeader(headerRow)) {
        await migrateLegacyPatientsTab(accessToken, spreadsheetId, patientsSheetId, 'legacy_phone_d');
      } else if (isPatientsWithOldIdHeader(headerRow)) {
        await migrateLegacyPatientsTab(accessToken, spreadsheetId, patientsSheetId, 'old_id_col_m');
      } else if (isPatientsWithFamilyAtColMHeader(headerRow)) {
        await migrateLegacyPatientsTab(accessToken, spreadsheetId, patientsSheetId, 'family_col_m');
      } else {
        // Ensure headers A1:N1 match latest schema (fills missing trailing columns like DOB & Family ID)
        const needsHeaderSync = HEADERS.PATIENTS.some(
          (expected, i) => (headerRow[i] || '').trim().toLowerCase() !== expected.toLowerCase()
        );
        if (needsHeaderSync) {
          headerData.push({
            range: `'${SHEET_TABS.PATIENTS}'!A1:N1`,
            values: [[...HEADERS.PATIENTS]],
          });
        }
      }
    } else if (tab === SHEET_TABS.PATIENT_NOTES) {
      const headerRow = vals[0] || [];
      if (!(headerRow[6] || '').trim() || !(headerRow[7] || '').trim()) {
        headerData.push({
          range: `'${SHEET_TABS.PATIENT_NOTES}'!G1:H1`,
          values: [[HEADERS.PATIENT_NOTES[6], HEADERS.PATIENT_NOTES[7]]],
        });
      }
    }
  }

  if (headerData.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: headerData,
        }),
      }
    );
  }

  // Ensure phone columns (E:H) on PATIENTS are formatted as plain text (@) to preserve leading zeros
  if (patientsSheetId !== undefined) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId: patientsSheetId,
                  startColumnIndex: 4,
                  endColumnIndex: 8,
                },
                cell: {
                  userEnteredFormat: {
                    numberFormat: { type: 'TEXT' },
                  },
                },
                fields: 'userEnteredFormat.numberFormat',
              },
            },
          ],
        }),
      }
    ).catch(() => {
      // Non-fatal formatting failure
    });
  }

  // Seed SETTINGS and initial Administrator row in USERS ONLY if empty
  const existingSettings = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${SHEET_TABS.SETTINGS}'!A2:B50`
  );
  if (existingSettings.length === 0) {
    const defaults: Array<[string, string]> = [
      ['spreadsheetId', spreadsheetId],
      ['spreadsheetName', updatedMeta.properties.title || SPREADSHEET_TITLE],
      ['calendarId', 'primary'],
      ['calendarName', 'Primary Calendar'],
      ['connectedAccount', owner.email],
      ['timeZone', defaultTimeZone || 'Asia/Karachi'],
      ['defaultDurationMinutes', '30'],
      ['gracePeriodMinutes', '30'],
      ['reminder24hEnabled', 'true'],
      ['reminder1hEnabled', 'true'],
      ['reminder15mEnabled', 'true'],
      ['missedAlertsEnabled', 'true'],
      ['browserNotificationsEnabled', 'true'],
      ['emailNotificationsEnabled', 'false'],
      ['notificationRecipients', owner.email],
      ['calendarSyncToken', ''],
      ['lastSyncedAt', new Date().toISOString()],
      ['clinicName', 'DentaDesk Clinic'],
      ['allowDoctorNotes', 'true'],
    ];
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${SHEET_TABS.SETTINGS}'!A2:B${defaults.length + 1}`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: defaults }),
      }
    );
  }

  const existingUsers = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${SHEET_TABS.USERS}'!A2:F100`
  );
  const ownerExists = existingUsers.some(
    (r) => (r[1] || '').trim().toLowerCase() === owner.email.toLowerCase()
  );
  if (existingUsers.length === 0 || !ownerExists) {
    const today = new Date().toISOString().slice(0, 10);
    await appendRows(accessToken, spreadsheetId, SHEET_TABS.USERS, [
      [
        `USR-${String(existingUsers.length + 1).padStart(3, '0')}`,
        owner.email,
        owner.name,
        'Administrator',
        'Active',
        today,
      ],
    ]);
  }
}

export async function appendRows(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rows: string[][]
): Promise<void> {
  if (rows.length === 0) return;
  const CHUNK_SIZE = 500;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ values: chunk }),
      }
    );
  }
}

export async function replaceTabRows(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  colEnd: string,
  rows: string[][]
): Promise<void> {
  // Clear rows below header safely, then write updated rows in batches
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A2:${colEnd}`)}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );
  if (rows.length === 0) return;
  const CHUNK_SIZE = 500;
  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE);
    const startRow = i + 2;
    const endRow = startRow + chunk.length - 1;
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A${startRow}:${colEnd}${endRow}`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: chunk }),
      }
    );
  }
}

export async function appendLog(
  accessToken: string,
  spreadsheetId: string,
  level: 'INFO' | 'WARN' | 'ERROR',
  source: string,
  message: string
): Promise<void> {
  try {
    await appendRows(accessToken, spreadsheetId, SHEET_TABS.LOGS, [
      [new Date().toISOString(), source, level, message],
    ]);
  } catch {
    // Logging must never break primary workflows
  }
}

// ---------- Serializers & Parsers ----------

function parseStoredCategory(raw: string): PatientCategory {
  const cleaned = (raw || '').trim().toLowerCase();
  if (cleaned === 'aligner' || cleaned === 'aligners' || cleaned.startsWith('aligner')) {
    return 'Aligner';
  }
  if (cleaned === 'ortho' || cleaned.startsWith('ortho')) {
    return 'Ortho';
  }
  return 'General';
}

export function isLegacyPatientsHeader(headerRow: string[] | undefined): boolean {
  if (!headerRow || headerRow.length === 0) return false;
  const colD = (headerRow[3] || '').trim().toLowerCase();
  const colH = (headerRow[7] || '').trim().toLowerCase();
  return colD.includes('phone') && colH === 'status';
}

export function isPatientsWithOldIdHeader(headerRow: string[] | undefined): boolean {
  if (!headerRow || headerRow.length < 13) return false;
  const colM = (headerRow[12] || '').trim().toLowerCase();
  return colM.includes('old id') || colM === 'file number' || colM === 'file no';
}

export function isPatientsWithFamilyAtColMHeader(headerRow: string[] | undefined): boolean {
  if (!headerRow || headerRow.length < 13) return false;
  const colM = (headerRow[12] || '').trim().toLowerCase();
  const colN = (headerRow[13] || '').trim().toLowerCase();
  return colM === 'family id' && colN !== 'family id';
}

export async function migrateLegacyPatientsTab(
  accessToken: string,
  spreadsheetId: string,
  patientsSheetId?: number,
  mode: 'legacy_phone_d' | 'old_id_col_m' | 'family_col_m' = 'legacy_phone_d'
): Promise<Patient[]> {
  const allLegacyRows = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${SHEET_TABS.PATIENTS}'!A2:N`
  );
  const nonBlankRows = allLegacyRows.filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
  const parser =
    mode === 'old_id_col_m'
      ? rowToPatientWithOldId
      : mode === 'family_col_m'
        ? rowToPatientWithFamilyColM
        : rowToPatientLegacy;
  const migratedPatients = allLegacyRows
    .map((r) => parser(r))
    .filter((p): p is Patient => p !== null);

  // Guard against ever wiping data if parsing unexpectedly yields zero records
  if (nonBlankRows.length > 0 && migratedPatients.length === 0) {
    throw new GoogleApiError(
      409,
      'Could not safely migrate existing Patients rows automatically. Please check column A (Patient ID) in Google Sheets.'
    );
  }

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${SHEET_TABS.PATIENTS}'!A:Z`)}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${SHEET_TABS.PATIENTS}'!A1:N1`)}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({ values: [[...HEADERS.PATIENTS]] }),
    }
  );

  const migratedRows = migratedPatients.map(patientToRow);
  const CHUNK_SIZE = 500;
  for (let i = 0; i < migratedRows.length; i += CHUNK_SIZE) {
    const chunk = migratedRows.slice(i, i + CHUNK_SIZE);
    const startRow = i + 2;
    const endRow = startRow + chunk.length - 1;
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`'${SHEET_TABS.PATIENTS}'!A${startRow}:N${endRow}`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: chunk }),
      }
    );
  }

  if (patientsSheetId !== undefined) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId: patientsSheetId,
                  startColumnIndex: 4,
                  endColumnIndex: 8,
                },
                cell: {
                  userEnteredFormat: {
                    numberFormat: { type: 'TEXT' },
                  },
                },
                fields: 'userEnteredFormat.numberFormat',
              },
            },
          ],
        }),
      }
    ).catch(() => {
      // Non-fatal formatting failure
    });
  }

  return migratedPatients;
}

export function rowToPatientLegacy(row: string[]): Patient | null {
  const patientId = (row[0] || '').trim();
  if (!patientId) return null;
  const category = parseStoredCategory(row[2] || '');
  const statRaw = (row[7] || '').trim();
  const status: PatientStatus = statRaw === 'Inactive' ? 'Inactive' : 'Active';
  return {
    patientId,
    familyId: (row[11] || '').trim() || undefined,
    patientName: (row[1] || '').trim(),
    category,
    phone1: String(row[3] ?? '').replace(/^'/, '').trim(),
    phone2: String(row[4] ?? '').replace(/^'/, '').trim(),
    phone3: String(row[5] ?? '').replace(/^'/, '').trim(),
    additionalPhones: String(row[6] ?? '').replace(/^'/, '').trim(),
    emailAddress: '',
    address: '',
    status,
    addedDate: (row[8] || '').trim(),
    updatedDate: (row[9] || '').trim(),
  };
}

export function rowToPatientWithFamilyColM(row: string[]): Patient | null {
  const patientId = (row[0] || '').trim();
  if (!patientId) return null;
  const category = parseStoredCategory(row[2] || '');
  const statRaw = (row[3] || '').trim();
  const status: PatientStatus = statRaw === 'Inactive' ? 'Inactive' : 'Active';
  return {
    patientId,
    patientName: (row[1] || '').trim(),
    category,
    status,
    phone1: String(row[4] ?? '').replace(/^'/, '').trim(),
    phone2: String(row[5] ?? '').replace(/^'/, '').trim(),
    phone3: String(row[6] ?? '').replace(/^'/, '').trim(),
    additionalPhones: String(row[7] ?? '').replace(/^'/, '').trim(),
    emailAddress: (row[8] || '').trim(),
    addedDate: (row[9] || '').trim(),
    updatedDate: (row[10] || '').trim(),
    address: (row[11] || '').trim(),
    dob: '',
    familyId: (row[12] || '').trim() || undefined,
  };
}

export function rowToPatientWithOldId(row: string[]): Patient | null {
  const patientId = (row[0] || '').trim();
  if (!patientId) return null;
  const category = parseStoredCategory(row[2] || '');
  const statRaw = (row[3] || '').trim();
  const status: PatientStatus = statRaw === 'Inactive' ? 'Inactive' : 'Active';
  return {
    patientId,
    patientName: (row[1] || '').trim(),
    category,
    status,
    phone1: String(row[4] ?? '').replace(/^'/, '').trim(),
    phone2: String(row[5] ?? '').replace(/^'/, '').trim(),
    phone3: String(row[6] ?? '').replace(/^'/, '').trim(),
    additionalPhones: String(row[7] ?? '').replace(/^'/, '').trim(),
    emailAddress: (row[8] || '').trim(),
    addedDate: (row[9] || '').trim(),
    updatedDate: (row[10] || '').trim(),
    address: (row[11] || '').trim(),
    dob: '',
    familyId: (row[13] || '').trim() || undefined,
  };
}

export function rowToPatient(row: string[]): Patient | null {
  const patientId = (row[0] || '').trim();
  if (!patientId) return null;
  const category = parseStoredCategory(row[2] || '');
  const statRaw = (row[3] || '').trim();
  const status: PatientStatus = statRaw === 'Inactive' ? 'Inactive' : 'Active';
  return {
    patientId,
    patientName: (row[1] || '').trim(),
    category,
    status,
    phone1: String(row[4] ?? '').replace(/^'/, '').trim(),
    phone2: String(row[5] ?? '').replace(/^'/, '').trim(),
    phone3: String(row[6] ?? '').replace(/^'/, '').trim(),
    additionalPhones: String(row[7] ?? '').replace(/^'/, '').trim(),
    emailAddress: (row[8] || '').trim(),
    addedDate: (row[9] || '').trim(),
    updatedDate: (row[10] || '').trim(),
    address: (row[11] || '').trim(),
    dob: (row[12] || '').trim(),
    familyId: (row[13] || '').trim() || undefined,
  };
}

export function patientToRow(p: Patient): string[] {
  return [
    p.patientId,
    p.patientName,
    p.category,
    p.status,
    p.phone1,
    p.phone2,
    p.phone3,
    p.additionalPhones,
    p.emailAddress || '',
    p.addedDate,
    p.updatedDate,
    p.address || '',
    p.dob || '',
    p.familyId || '',
  ];
}

export function rowToAppointment(row: string[]): Appointment | null {
  const appointmentId = (row[0] || '').trim();
  if (!appointmentId) return null;
  const statusRaw = (row[8] || 'Upcoming').trim();
  const allowed: AppointmentStatus[] = ['Upcoming', 'Completed', 'Missed', 'Cancelled', 'Rescheduled'];
  const status: AppointmentStatus = allowed.includes(statusRaw as AppointmentStatus)
    ? (statusRaw as AppointmentStatus)
    : 'Upcoming';
  return {
    appointmentId,
    patientId: (row[1] || '').trim(),
    patientName: (row[2] || '').trim(),
    doctorId: (row[3] || '').trim(),
    doctorName: (row[4] || '').trim(),
    date: (row[5] || '').trim(),
    time: (row[6] || '').trim(),
    durationMinutes: Math.max(5, parseInt(row[7] || '30', 10) || 30),
    status,
    notes: (row[9] || '').trim(),
    createdDate: (row[10] || '').trim(),
    updatedDate: (row[11] || '').trim(),
    calendarEventId: (row[12] || '').trim(),
    originalAppointmentId: (row[13] || '').trim(),
    reminder24hSent: String(row[14] || '').toUpperCase() === 'TRUE',
    reminder1hSent: String(row[15] || '').toUpperCase() === 'TRUE',
    missedAlertSent: String(row[16] || '').toUpperCase() === 'TRUE',
  };
}

export function appointmentToRow(a: Appointment): string[] {
  return [
    a.appointmentId,
    a.patientId,
    a.patientName,
    a.doctorId,
    a.doctorName,
    a.date,
    a.time,
    String(a.durationMinutes),
    a.status,
    a.notes,
    a.createdDate,
    a.updatedDate,
    a.calendarEventId,
    a.originalAppointmentId,
    a.reminder24hSent ? 'TRUE' : 'FALSE',
    a.reminder1hSent ? 'TRUE' : 'FALSE',
    a.missedAlertSent ? 'TRUE' : 'FALSE',
  ];
}

export function rowToDoctor(row: string[]): Doctor | null {
  const doctorId = (row[0] || '').trim();
  if (!doctorId) return null;
  const status: DoctorStatus = (row[2] || '').trim() === 'Inactive' ? 'Inactive' : 'Active';
  return {
    doctorId,
    doctorName: (row[1] || '').trim(),
    status,
    addedDate: (row[3] || '').trim(),
  };
}

export function doctorToRow(d: Doctor): string[] {
  return [d.doctorId, d.doctorName, d.status, d.addedDate];
}

export function rowToNotification(row: string[]): NotificationRecord | null {
  const id = (row[0] || '').trim();
  if (!id) return null;
  const typeRaw = (row[1] || 'missed').trim();
  const allowed: NotificationType[] = ['upcoming_24h', 'upcoming_1h', 'upcoming_15m', 'missed'];
  const type: NotificationType = allowed.includes(typeRaw as NotificationType)
    ? (typeRaw as NotificationType)
    : 'missed';
  const category = parseStoredCategory(row[5] || '');
  return {
    notificationId: id,
    type,
    appointmentId: (row[2] || '').trim(),
    patientId: (row[3] || '').trim(),
    patientName: (row[4] || '').trim(),
    category,
    phone: String(row[6] ?? '').replace(/^'/, '').trim(),
    doctorName: (row[7] || '').trim(),
    scheduledDate: (row[8] || '').trim(),
    scheduledTime: (row[9] || '').trim(),
    message: (row[10] || '').trim(),
    createdAt: (row[11] || '').trim(),
    read: String(row[12] || '').toUpperCase() === 'TRUE',
    dismissed: String(row[13] || '').toUpperCase() === 'TRUE',
    channel: (row[14] || 'In-App').trim(),
  };
}

export function notificationToRow(n: NotificationRecord): string[] {
  return [
    n.notificationId,
    n.type,
    n.appointmentId,
    n.patientId,
    n.patientName,
    n.category,
    n.phone,
    n.doctorName,
    n.scheduledDate,
    n.scheduledTime,
    n.message,
    n.createdAt,
    n.read ? 'TRUE' : 'FALSE',
    n.dismissed ? 'TRUE' : 'FALSE',
    n.channel,
  ];
}

export function rowToUser(row: string[]): UserRecord | null {
  const userId = (row[0] || '').trim();
  const email = (row[1] || '').trim().toLowerCase();
  if (!userId || !email) return null;
  const roleRaw = (row[3] || 'Reception').trim();
  const allowedRoles: UserRole[] = ['Administrator', 'Reception', 'Doctor'];
  const role: UserRole = allowedRoles.includes(roleRaw as UserRole)
    ? (roleRaw as UserRole)
    : 'Reception';
  const status: UserAccountStatus = (row[4] || '').trim() === 'Inactive' ? 'Inactive' : 'Active';
  return {
    userId,
    email,
    name: (row[2] || email).trim(),
    role,
    status,
    addedDate: (row[5] || '').trim(),
  };
}

export function userToRow(u: UserRecord): string[] {
  return [u.userId, u.email.toLowerCase(), u.name, u.role, u.status, u.addedDate];
}

export function rowToPatientNote(row: string[]): PatientNote | null {
  const noteId = (row[0] || '').trim();
  const patientId = (row[1] || '').trim();
  if (!noteId || !patientId) return null;
  const authorTypeRaw = (row[6] || '').trim().toLowerCase();
  const authorType: 'staff' | 'doctor' | undefined =
    authorTypeRaw === 'doctor' ? 'doctor' : authorTypeRaw === 'staff' ? 'staff' : undefined;
  return {
    noteId,
    patientId,
    content: (row[2] || '').trim(),
    createdAt: (row[3] || '').trim(),
    authorEmail: (row[4] || '').trim(),
    authorName: (row[5] || '').trim(),
    authorType,
    authorDoctorId: (row[7] || '').trim() || undefined,
  };
}

export function patientNoteToRow(n: PatientNote): string[] {
  return [
    n.noteId,
    n.patientId,
    n.content,
    n.createdAt,
    n.authorEmail,
    n.authorName,
    n.authorType || 'staff',
    n.authorDoctorId || '',
  ];
}

export function rowToFamily(row: string[]): Family | null {
  const familyId = (row[0] || '').trim();
  const familyName = (row[1] || '').trim();
  if (!familyId || !familyName) return null;
  return {
    familyId,
    familyName,
    notes: (row[2] || '').trim(),
    createdDate: (row[3] || '').trim(),
  };
}

export function familyToRow(f: Family): string[] {
  return [f.familyId, f.familyName, f.notes || '', f.createdDate || ''];
}

export function rowToTrash(row: string[]): TrashRecord | null {
  const trashId = (row[0] || '').trim();
  if (!trashId) return null;
  const allowed: TrashItemType[] = ['patient', 'doctor', 'appointment', 'note', 'family'];
  const rawType = (row[1] || '').trim().toLowerCase() as TrashItemType;
  const itemType: TrashItemType = allowed.includes(rawType) ? rawType : 'patient';
  return {
    trashId,
    itemType,
    originalId: (row[2] || '').trim(),
    title: (row[3] || '').trim(),
    summary: (row[4] || '').trim(),
    payloadJson: row[5] || '{}',
    deletedAt: (row[6] || '').trim(),
    deletedBy: (row[7] || '').trim(),
  };
}

export function trashToRow(t: TrashRecord): string[] {
  return [
    t.trashId,
    t.itemType,
    t.originalId,
    t.title,
    t.summary,
    t.payloadJson,
    t.deletedAt,
    t.deletedBy,
  ];
}

export function rowsToSettings(rows: string[][], spreadsheetId: string): AppSettings {
  const map = new Map<string, string>();
  for (const r of rows) {
    const k = (r[0] || '').trim();
    if (k) map.set(k, String(r[1] ?? '').trim());
  }
  const boolVal = (k: string, fallback: boolean) => {
    const v = map.get(k);
    if (v === undefined || v === '') return fallback;
    return v.toLowerCase() === 'true';
  };
  return {
    spreadsheetId: map.get('spreadsheetId') || spreadsheetId,
    spreadsheetName: map.get('spreadsheetName') || SPREADSHEET_TITLE,
    calendarId: map.get('calendarId') || 'primary',
    calendarName: map.get('calendarName') || 'Primary Calendar',
    connectedAccount: map.get('connectedAccount') || '',
    timeZone: map.get('timeZone') || 'Asia/Karachi',
    defaultDurationMinutes: Math.max(5, parseInt(map.get('defaultDurationMinutes') || '30', 10) || 30),
    gracePeriodMinutes: Math.max(5, parseInt(map.get('gracePeriodMinutes') || '30', 10) || 30),
    reminder24hEnabled: boolVal('reminder24hEnabled', true),
    reminder1hEnabled: boolVal('reminder1hEnabled', true),
    reminder15mEnabled: boolVal('reminder15mEnabled', true),
    missedAlertsEnabled: boolVal('missedAlertsEnabled', true),
    browserNotificationsEnabled: boolVal('browserNotificationsEnabled', true),
    emailNotificationsEnabled: boolVal('emailNotificationsEnabled', false),
    notificationRecipients: map.get('notificationRecipients') || '',
    calendarSyncToken: map.get('calendarSyncToken') || '',
    lastSyncedAt: map.get('lastSyncedAt') || '',
    clinicName: map.get('clinicName') || 'DentaDesk Clinic',
    allowDoctorNotes: boolVal('allowDoctorNotes', true),
  };
}

export function settingsToRows(s: AppSettings): string[][] {
  return [
    ['spreadsheetId', s.spreadsheetId],
    ['spreadsheetName', s.spreadsheetName],
    ['calendarId', s.calendarId],
    ['calendarName', s.calendarName],
    ['connectedAccount', s.connectedAccount],
    ['timeZone', s.timeZone],
    ['defaultDurationMinutes', String(s.defaultDurationMinutes)],
    ['gracePeriodMinutes', String(s.gracePeriodMinutes)],
    ['reminder24hEnabled', s.reminder24hEnabled ? 'true' : 'false'],
    ['reminder1hEnabled', s.reminder1hEnabled ? 'true' : 'false'],
    ['reminder15mEnabled', s.reminder15mEnabled ? 'true' : 'false'],
    ['missedAlertsEnabled', s.missedAlertsEnabled ? 'true' : 'false'],
    ['browserNotificationsEnabled', s.browserNotificationsEnabled ? 'true' : 'false'],
    ['emailNotificationsEnabled', s.emailNotificationsEnabled ? 'true' : 'false'],
    ['notificationRecipients', s.notificationRecipients],
    ['calendarSyncToken', s.calendarSyncToken],
    ['lastSyncedAt', s.lastSyncedAt],
    ['clinicName', s.clinicName],
    ['allowDoctorNotes', s.allowDoctorNotes ? 'true' : 'false'],
  ];
}

export async function readAllClinicData(accessToken: string, spreadsheetId: string) {
  const ranges = [
    `'${SHEET_TABS.PATIENTS}'!A1:N`,
    `'${SHEET_TABS.APPOINTMENTS}'!A2:Q`,
    `'${SHEET_TABS.DOCTORS}'!A2:D`,
    `'${SHEET_TABS.SETTINGS}'!A2:B`,
    `'${SHEET_TABS.NOTIFICATIONS}'!A2:O`,
    `'${SHEET_TABS.USERS}'!A2:F`,
    `'${SHEET_TABS.LOGS}'!A2:D`,
  ];

  const batch = await googleFetch<{ valueRanges?: Array<{ values?: string[][] }> }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?valueRenderOption=FORMATTED_VALUE&${ranges
      .map((r) => `ranges=${encodeURIComponent(r)}`)
      .join('&')}`,
    accessToken
  );

  const vr = batch.valueRanges || [];
  const rawPatientRows = vr[0]?.values || [];
  const patientHeader = rawPatientRows[0] || [];
  const patientDataRows = rawPatientRows.slice(1);
  const useLegacyPatients = isLegacyPatientsHeader(patientHeader);
  const useOldIdPatients = !useLegacyPatients && isPatientsWithOldIdHeader(patientHeader);
  const useFamilyColMPatients =
    !useLegacyPatients && !useOldIdPatients && isPatientsWithFamilyAtColMHeader(patientHeader);
  let patients = patientDataRows
    .map(
      useLegacyPatients
        ? rowToPatientLegacy
        : useOldIdPatients
          ? rowToPatientWithOldId
          : useFamilyColMPatients
            ? rowToPatientWithFamilyColM
            : rowToPatient
    )
    .filter((x): x is Patient => x !== null);
  if (useLegacyPatients || useOldIdPatients || useFamilyColMPatients) {
    // Keep headers and rows aligned to the latest 14-column schema (DOB col M, Family ID col N)
    try {
      const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
      const patientsSheetId = meta.sheets.find(
        (s) => s.properties.title === SHEET_TABS.PATIENTS
      )?.properties.sheetId;
      patients = await migrateLegacyPatientsTab(
        accessToken,
        spreadsheetId,
        patientsSheetId,
        useOldIdPatients
          ? 'old_id_col_m'
          : useFamilyColMPatients
            ? 'family_col_m'
            : 'legacy_phone_d'
      );
    } catch {
      // If user has read-only access or migration is deferred, return safely parsed rows
    }
  }
  const appointments = (vr[1]?.values || [])
    .map(rowToAppointment)
    .filter((x): x is Appointment => x !== null);
  const doctors = (vr[2]?.values || []).map(rowToDoctor).filter((x): x is Doctor => x !== null);
  const settings = rowsToSettings(vr[3]?.values || [], spreadsheetId);
  const notifications = (vr[4]?.values || [])
    .map(rowToNotification)
    .filter((x): x is NotificationRecord => x !== null);
  const users = (vr[5]?.values || []).map(rowToUser).filter((x): x is UserRecord => x !== null);
  const logs: SyncLogEntry[] = (vr[6]?.values || [])
    .filter((r) => r[0])
    .slice(-50)
    .reverse()
    .map((r) => ({
      timestamp: r[0] || '',
      source: r[1] || '',
      level: r[2] === 'ERROR' ? 'ERROR' : r[2] === 'WARN' ? 'WARN' : 'INFO',
      message: r[3] || '',
    }));

  let patientNotes: PatientNote[] = [];
  try {
    const noteRows = await readSheetValues(
      accessToken,
      spreadsheetId,
      `'${SHEET_TABS.PATIENT_NOTES}'!A2:H`
    );
    patientNotes = noteRows.map(rowToPatientNote).filter((x): x is PatientNote => x !== null);
  } catch {
    patientNotes = [];
  }

  let families: Family[] = [];
  try {
    const familyRows = await readSheetValues(
      accessToken,
      spreadsheetId,
      `'${SHEET_TABS.FAMILIES}'!A2:D`
    );
    families = familyRows.map(rowToFamily).filter((x): x is Family => x !== null);
  } catch {
    families = [];
  }

  let trash: TrashRecord[] = [];
  try {
    const trashRows = await readSheetValues(
      accessToken,
      spreadsheetId,
      `'${SHEET_TABS.TRASH}'!A2:H`
    );
    trash = trashRows.map(rowToTrash).filter((x): x is TrashRecord => x !== null);
  } catch {
    trash = [];
  }

  return {
    patients,
    appointments,
    doctors,
    settings,
    notifications,
    users,
    logs,
    patientNotes,
    families,
    trash,
  };
}

async function ensureOptionalTab(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  headers: readonly string[],
  endColLetter: string
): Promise<void> {
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const exists = meta.sheets.some((s) => s.properties.title === tabName);
  if (!exists) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: tabName,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            },
          ],
        }),
      }
    );
  }
  const existingHeader = await readSheetValues(
    accessToken,
    spreadsheetId,
    `'${tabName}'!A1:${endColLetter}1`
  ).catch(() => [] as string[][]);
  const currentCols = existingHeader[0] || [];
  if (currentCols.length < headers.length) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${tabName}'!A1:${endColLetter}1`)}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ values: [[...headers]] }),
      }
    );
  }
}

export async function ensurePatientNotesTab(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  return ensureOptionalTab(accessToken, spreadsheetId, SHEET_TABS.PATIENT_NOTES, HEADERS.PATIENT_NOTES, 'H');
}

export async function ensureFamiliesTab(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  return ensureOptionalTab(accessToken, spreadsheetId, SHEET_TABS.FAMILIES, HEADERS.FAMILIES, 'D');
}

export async function ensureTrashTab(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  return ensureOptionalTab(accessToken, spreadsheetId, SHEET_TABS.TRASH, HEADERS.TRASH, 'H');
}

// ---------- Google Calendar API Helpers ----------

export interface CalendarListItem {
  id: string;
  summary: string;
  primary?: boolean;
  timeZone?: string;
}

export async function listGoogleCalendars(accessToken: string): Promise<CalendarListItem[]> {
  const res = await googleFetch<{ items?: CalendarListItem[] }>(
    'https://www.googleapis.com/calendar/v3/users/me/calendarList',
    accessToken
  );
  return (res.items || []).map((c) => ({
    id: c.id,
    summary: c.summary || c.id,
    primary: c.primary,
    timeZone: c.timeZone,
  }));
}

function buildEventPayload(params: {
  appointment: Appointment;
  patient?: Patient;
  timeZone: string;
}) {
  const { appointment, patient, timeZone } = params;
  const startMs = zonedDateTimeToUtcMs(appointment.date, appointment.time, timeZone);
  const endMs = startMs + Math.max(5, appointment.durationMinutes) * 60000;

  let summary = buildCalendarEventTitle(
    appointment.patientId,
    appointment.patientName,
    appointment.doctorName
  );
  let colorId: string | undefined;
  let status: 'confirmed' | 'cancelled' = 'confirmed';

  if (appointment.status === 'Missed') {
    summary += ' [MISSED]';
    colorId = '11'; // Tomato red
  } else if (appointment.status === 'Completed') {
    summary += ' [COMPLETED]';
    colorId = '10'; // Basil green
  } else if (appointment.status === 'Rescheduled') {
    summary += ' [RESCHEDULED]';
    colorId = '8'; // Graphite
  } else if (appointment.status === 'Cancelled') {
    summary += ' [CANCELLED]';
    status = 'cancelled';
  }

  return {
    summary,
    description: buildCalendarEventDescription({ appointment, patient }),
    start: {
      dateTime: new Date(startMs).toISOString(),
      timeZone,
    },
    end: {
      dateTime: new Date(endMs).toISOString(),
      timeZone,
    },
    status,
    ...(colorId ? { colorId } : {}),
    reminders: {
      useDefault: false,
      overrides: [
        { method: 'popup', minutes: 15 },
        { method: 'popup', minutes: 60 },
        { method: 'popup', minutes: 1440 },
      ],
    },
    extendedProperties: {
      private: {
        dentadeskAppointmentId: appointment.appointmentId,
        dentadeskPatientId: appointment.patientId,
      },
    },
  };
}

export async function createCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  appointment: Appointment;
  patient?: Patient;
  timeZone: string;
}): Promise<string> {
  const { accessToken, calendarId, appointment, patient, timeZone } = params;
  const targetCal = calendarId || 'primary';
  const payload = buildEventPayload({ appointment, patient, timeZone });
  const created = await googleFetch<{ id: string }>(
    `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events`,
    accessToken,
    { method: 'POST', body: JSON.stringify(payload) }
  );
  return created.id;
}

export async function updateCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  eventId: string;
  appointment: Appointment;
  patient?: Patient;
  timeZone: string;
}): Promise<string> {
  const { accessToken, calendarId, eventId, appointment, patient, timeZone } = params;
  const targetCal = calendarId || 'primary';
  if (!eventId) {
    return createCalendarEvent({ accessToken, calendarId: targetCal, appointment, patient, timeZone });
  }
  const payload = buildEventPayload({ appointment, patient, timeZone });
  try {
    const updated = await googleFetch<{ id: string }>(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events/${encodeURIComponent(eventId)}`,
      accessToken,
      { method: 'PATCH', body: JSON.stringify(payload) }
    );
    return updated.id;
  } catch (err) {
    if (err instanceof GoogleApiError && err.status === 404) {
      // Recreate event if manually deleted in Google Calendar (while preserving appointment history)
      return createCalendarEvent({ accessToken, calendarId: targetCal, appointment, patient, timeZone });
    }
    throw err;
  }
}

export async function deleteCalendarEvent(params: {
  accessToken: string;
  calendarId: string;
  eventId: string;
}): Promise<void> {
  const { accessToken, calendarId, eventId } = params;
  if (!eventId) return;
  const targetCal = calendarId || 'primary';
  try {
    await googleFetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events/${encodeURIComponent(eventId)}`,
      accessToken,
      { method: 'DELETE' }
    );
  } catch (err) {
    if (err instanceof GoogleApiError && (err.status === 404 || err.status === 410)) {
      return;
    }
    throw err;
  }
}

export interface CalendarSyncChanges {
  nextSyncToken: string;
  events: Array<{
    id: string;
    status?: string;
    start?: { dateTime?: string };
    end?: { dateTime?: string };
    summary?: string;
    extendedProperties?: { private?: Record<string, string> };
  }>;
}

export async function syncCalendarChanges(
  accessToken: string,
  calendarId: string,
  syncToken?: string
): Promise<CalendarSyncChanges> {
  const targetCal = calendarId || 'primary';
  const params = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250' });
  if (syncToken) {
    params.set('syncToken', syncToken);
  } else {
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    params.set('timeMin', since);
  }

  try {
    const res = await googleFetch<{ items?: CalendarSyncChanges['events']; nextSyncToken?: string }>(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(targetCal)}/events?${params.toString()}`,
      accessToken
    );
    return {
      nextSyncToken: res.nextSyncToken || syncToken || '',
      events: res.items || [],
    };
  } catch (err) {
    // 410 GONE indicates expired syncToken — perform full sync reset
    if (err instanceof GoogleApiError && err.status === 410) {
      return syncCalendarChanges(accessToken, targetCal, undefined);
    }
    throw err;
  }
}
