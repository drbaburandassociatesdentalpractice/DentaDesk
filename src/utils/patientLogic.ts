import type {
  DuplicateResolution,
  ImportColumnMapping,
  ImportFieldKey,
  ImportSummary,
  MissingIdSummary,
  Patient,
  PatientCategory,
  PatientStatus,
  RawImportRow,
  ValidatedImportRow,
} from '../types';

export const PATIENT_CATEGORIES: PatientCategory[] = ['Ortho', 'General', 'Aligner'];
export const PATIENT_STATUSES: PatientStatus[] = ['Active', 'Inactive'];

export const PATIENT_EXCEL_HEADERS = [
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
] as const;

export const PATIENT_FULL_HEADERS = [
  ...PATIENT_EXCEL_HEADERS,
  'DOB',
  'Family ID',
] as const;

export const IMPORT_FIELD_ALIASES: Record<ImportFieldKey, string[]> = {
  patientId: [
    'patient id',
    'patientid',
    'id',
    'reg no',
    'reg number',
    'registration number',
    'registration no',
    'record id',
    'pat id',
    'mrn',
  ],
  patientName: [
    'patient name',
    'patientname',
    'name',
    'full name',
    'fullname',
    'patient',
  ],
  category: [
    'category',
    'type',
    'patient type',
    'patient category',
    'dept',
    'department',
  ],
  status: [
    'status',
    'patient status',
    'state',
    'active',
    'active/inactive',
  ],
  phone1: [
    'phone 1',
    'phone1',
    'phone',
    'mobile',
    'contact',
    'primary phone',
    'primary number',
    'phone number',
    'mobile number',
    'cell',
    'tel',
    'telephone',
    'contact number',
    'whatsapp',
  ],
  phone2: [
    'phone 2',
    'phone2',
    'secondary phone',
    'second phone',
    'mobile 2',
    'alternate number',
    'phone no 2',
    'contact 2',
  ],
  phone3: [
    'phone 3',
    'phone3',
    'alternate phone',
    'third phone',
    'mobile 3',
    'phone no 3',
    'contact 3',
  ],
  additionalPhones: [
    'other phone number',
    'other phone numbers',
    'other phone',
    'additional phone numbers',
    'additional phones',
    'extra phones',
    'more phones',
    'additional contact',
  ],
  emailAddress: [
    'email address',
    'email',
    'e mail',
    'mail',
    'patient email',
  ],
  addedDate: [
    'added date',
    'date added',
    'created date',
    'registration date',
    'reg date',
  ],
  updatedDate: [
    'updated date',
    'last updated',
    'modified date',
    'update date',
  ],
  address: [
    'address',
    'home address',
    'street address',
    'location',
    'city',
  ],
  dob: [
    'dob',
    'date of birth',
    'birth date',
    'birthdate',
    'birthday',
    'd o b',
    'born',
  ],
};

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function autoMapImportHeaders(headers: string[]): ImportColumnMapping {
  const mapping: ImportColumnMapping = {
    patientId: '',
    patientName: '',
    category: '',
    status: '',
    phone1: '',
    phone2: '',
    phone3: '',
    additionalPhones: '',
    emailAddress: '',
    addedDate: '',
    updatedDate: '',
    address: '',
    dob: '',
  };
  const used = new Set<string>();
  const normalizedPairs = headers.map((raw) => ({ raw, norm: normalizeHeader(raw) }));

  // Pass 1: exact alias matches in priority order
  (Object.keys(IMPORT_FIELD_ALIASES) as ImportFieldKey[]).forEach((field) => {
    const aliases = IMPORT_FIELD_ALIASES[field];
    for (const alias of aliases) {
      const match = normalizedPairs.find((p) => !used.has(p.raw) && p.norm === alias);
      if (match) {
        mapping[field] = match.raw;
        used.add(match.raw);
        return;
      }
    }
  });

  // Pass 2: substring matches for unmapped fields
  (Object.keys(IMPORT_FIELD_ALIASES) as ImportFieldKey[]).forEach((field) => {
    if (mapping[field]) return;
    const aliases = IMPORT_FIELD_ALIASES[field];
    for (const alias of aliases) {
      if (alias.length < 4) continue;
      const match = normalizedPairs.find((p) => !used.has(p.raw) && p.norm.includes(alias));
      if (match) {
        mapping[field] = match.raw;
        used.add(match.raw);
        return;
      }
    }
  });

  return mapping;
}

/**
 * Normalizes a phone string while strictly preserving leading zeros and leading '+'.
 * Also unwraps Excel formula text literals like ="03001234567" or leading apostrophes.
 */
export function normalizePhoneText(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value).trim();
  if (!str) return '';
  // Strip Excel CSV formula wrapper ="03001234567"
  if (str.startsWith('="') && str.endsWith('"')) {
    str = str.slice(2, -1).trim();
  }
  // Strip leading spreadsheet text apostrophe
  if (str.startsWith("'")) {
    str = str.slice(1).trim();
  }
  // Reject obvious scientific notation if somehow produced (keep raw digits otherwise)
  return str.replace(/\s+/g, ' ').trim();
}

export function isValidPhoneFormat(phone: string): boolean {
  if (!phone) return true; // empty optional phones are valid; required check happens separately
  // Allow digits, +, -, spaces, parentheses; must contain 7-15 digits
  if (!/^[+]?[0-9()\-\s.]+$/.test(phone)) return false;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function isValidEmailFormat(email: string): boolean {
  if (!email) return true; // email is optional
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Normalizes a DOB string (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, MM/DD/YYYY when unambiguous,
 * or text dates like "15 Mar 1998") to YYYY-MM-DD. Returns '' for blank/invalid inputs.
 */
export function normalizeDobText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  let m = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidYmd(y, mo, d) ? formatYmd(y, mo, d) : '';
  }

  // DD/MM/YYYY or DD-MM-YYYY (also handles MM/DD/YYYY when second number > 12)
  m = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    if (b > 12 && a <= 12) {
      return isValidYmd(y, a, b) ? formatYmd(y, a, b) : '';
    }
    return isValidYmd(y, b, a) ? formatYmd(y, b, a) : '';
  }

  // ISO timestamp prefix like 1995-03-15T00:00:00.000Z
  m = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return isValidYmd(y, mo, d) ? formatYmd(y, mo, d) : '';
  }

  // Fallback textual dates (e.g. "15 Mar 1998", "Mar 15, 1998")
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const mo = parsed.getMonth() + 1;
    const d = parsed.getDate();
    if (isValidYmd(y, mo, d)) {
      return formatYmd(y, mo, d);
    }
  }

  return '';
}

function parseReferenceYmd(referenceDate?: Date | string): { year: number; month: number; day: number } {
  if (typeof referenceDate === 'string') {
    const norm = normalizeDobText(referenceDate);
    if (norm) {
      const [y, m, d] = norm.split('-').map(Number);
      return { year: y, month: m, day: d };
    }
  }
  const ref = referenceDate instanceof Date ? referenceDate : new Date();
  return {
    year: ref.getFullYear(),
    month: ref.getMonth() + 1,
    day: ref.getDate(),
  };
}

/**
 * Calculates age in completed years from DOB (returns null if blank, invalid, or in the future).
 */
export function calculateAgeFromDob(dob: string, referenceDate?: Date | string): number | null {
  const normalized = normalizeDobText(dob);
  if (!normalized) return null;
  const [by, bm, bd] = normalized.split('-').map(Number);
  const ref = parseReferenceYmd(referenceDate);

  let age = ref.year - by;
  if (ref.month < bm || (ref.month === bm && ref.day < bd)) {
    age -= 1;
  }
  if (age < 0 || age > 130) return null;
  return age;
}

/**
 * Returns a concise human-readable age label (e.g. "28 yrs", "1 yr", "6 mos", or "" if unavailable).
 */
export function formatAgeFromDob(dob: string, referenceDate?: Date | string): string {
  const normalized = normalizeDobText(dob);
  if (!normalized) return '';
  const years = calculateAgeFromDob(normalized, referenceDate);
  if (years === null) return '';
  if (years === 0) {
    const [by, bm, bd] = normalized.split('-').map(Number);
    const ref = parseReferenceYmd(referenceDate);
    let months = (ref.year - by) * 12 + (ref.month - bm);
    if (ref.day < bd) months -= 1;
    if (months <= 0) return '< 1 mo';
    return months === 1 ? '1 mo' : `${months} mos`;
  }
  return years === 1 ? '1 yr' : `${years} yrs`;
}

export function normalizeCategory(
  raw: string,
  manualOverrides?: Record<string, PatientCategory>
): PatientCategory | null {
  const cleaned = (raw || '').trim();
  if (!cleaned) return null;
  if (manualOverrides && manualOverrides[cleaned]) {
    return manualOverrides[cleaned];
  }
  const lower = cleaned.toLowerCase();
  if (
    lower === 'aligner' ||
    lower === 'aligners' ||
    lower === 'clear aligner' ||
    lower === 'clear aligners' ||
    lower === 'invisalign' ||
    lower.startsWith('aligner')
  ) {
    return 'Aligner';
  }
  if (
    lower === 'ortho' ||
    lower === 'orthodontic' ||
    lower === 'orthodontics' ||
    lower === 'orthodontia' ||
    lower === 'braces' ||
    lower.startsWith('ortho')
  ) {
    return 'Ortho';
  }
  if (
    lower === 'general' ||
    lower === 'general dentistry' ||
    lower === 'general patient' ||
    lower === 'gen' ||
    lower === 'gdp' ||
    lower === 'dental' ||
    lower === 'regular' ||
    lower.startsWith('general')
  ) {
    return 'General';
  }
  return null;
}

export function normalizeStatus(raw: string): { status: PatientStatus; valid: boolean; missing: boolean } {
  const cleaned = (raw || '').trim();
  if (!cleaned) {
    return { status: 'Active', valid: true, missing: true };
  }
  const lower = cleaned.toLowerCase();
  if (['active', 'a', 'current', 'ongoing', 'yes', '1', 'open'].includes(lower)) {
    return { status: 'Active', valid: true, missing: false };
  }
  if (['inactive', 'i', 'completed', 'finished', 'closed', 'no', '0', 'archived'].includes(lower)) {
    return { status: 'Inactive', valid: true, missing: false };
  }
  return { status: 'Active', valid: false, missing: false };
}

export function extractPatientIdParts(
  patientId: string
): { prefix: string; num: number; digits: string } | null {
  const trimmed = (patientId || '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(.*?)(\d+)$/);
  if (!match) return null;
  const num = parseInt(match[2], 10);
  if (!Number.isFinite(num) || num < 0) return null;
  return {
    prefix: match[1].toUpperCase(),
    num,
    digits: match[2],
  };
}

function canonicalSortPrefix(prefix: string): string {
  const upper = prefix.toUpperCase();
  if (upper === 'PAT-' || upper === 'PAT_' || upper === 'PAT ' || upper === 'PAT') {
    return 'PAT';
  }
  return upper;
}

export function comparePatientIds(a: string, b: string): number {
  const pa = extractPatientIdParts(a);
  const pb = extractPatientIdParts(b);
  if (pa && pb) {
    const ca = canonicalSortPrefix(pa.prefix);
    const cb = canonicalSortPrefix(pb.prefix);
    if (ca === cb) {
      if (pa.num !== pb.num) return pa.num - pb.num;
    } else {
      const pCmp = ca.localeCompare(cb, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (pCmp !== 0) return pCmp;
      if (pa.num !== pb.num) return pa.num - pb.num;
    }
  } else if (pa && !pb) {
    return -1;
  } else if (!pa && pb) {
    return 1;
  }
  return (a || '').localeCompare(b || '', undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

function formatSequenceId(prefix: string, num: number, padWidth: number): string {
  const numStr = padWidth > 0 ? String(num).padStart(padWidth, '0') : String(num);
  return `${prefix}${numStr}`;
}

export function findMissingPatientIds(
  ids: Iterable<string>,
  options?: { maxListedIds?: number; maxListedRanges?: number }
): MissingIdSummary {
  const maxListedIds = options?.maxListedIds ?? 200;
  const maxListedRanges = options?.maxListedRanges ?? 50;

  const byPrefix = new Map<
    string,
    { numbers: Set<number>; maxDigitLen: number; hasUnpadded: boolean }
  >();

  for (const rawId of ids) {
    const parts = extractPatientIdParts(rawId);
    if (!parts || parts.num <= 0) continue;
    let bucket = byPrefix.get(parts.prefix);
    if (!bucket) {
      bucket = { numbers: new Set<number>(), maxDigitLen: 0, hasUnpadded: false };
      byPrefix.set(parts.prefix, bucket);
    }
    bucket.numbers.add(parts.num);
    if (parts.digits.length > bucket.maxDigitLen) {
      bucket.maxDigitLen = parts.digits.length;
    }
    if (parts.digits.length === 1 || !parts.digits.startsWith('0')) {
      bucket.hasUnpadded = true;
    }
  }

  if (byPrefix.size === 0) {
    return {
      prefix: 'PAT-',
      padWidth: 4,
      minNumber: 0,
      maxNumber: 0,
      rangeStart: 0,
      totalMissing: 0,
      missingNumbers: [],
      missingIds: [],
      missingRanges: [],
    };
  }

  // Pick dominant prefix (most unique IDs; tie-break PAT- then alphabetical)
  let prefix = '';
  let bestCount = -1;
  for (const [p, data] of byPrefix.entries()) {
    const count = data.numbers.size;
    if (
      count > bestCount ||
      (count === bestCount && p === 'PAT-') ||
      (count === bestCount && prefix !== 'PAT-' && p.localeCompare(prefix) < 0)
    ) {
      bestCount = count;
      prefix = p;
    }
  }

  const dominant = byPrefix.get(prefix)!;
  const sortedNums = Array.from(dominant.numbers).sort((a, b) => a - b);
  const minNumber = sortedNums[0];
  const maxNumber = sortedNums[sortedNums.length - 1];
  const rangeStart = minNumber <= 50 ? 1 : minNumber;

  const padWidth = dominant.hasUnpadded ? 0 : dominant.maxDigitLen;

  let totalMissing = 0;
  const missingNumbers: number[] = [];
  const missingIds: string[] = [];
  const missingRanges: string[] = [];

  let cursor = rangeStart;
  for (const n of sortedNums) {
    if (n < cursor) continue;
    if (n > cursor) {
      const gapStart = cursor;
      const gapEnd = n - 1;
      const gapLen = gapEnd - gapStart + 1;
      totalMissing += gapLen;

      if (missingRanges.length < maxListedRanges) {
        const startId = formatSequenceId(prefix, gapStart, padWidth);
        const endId = formatSequenceId(prefix, gapEnd, padWidth);
        missingRanges.push(gapStart === gapEnd ? startId : `${startId} – ${endId}`);
      }

      if (missingNumbers.length < maxListedIds) {
        const take = Math.min(gapLen, maxListedIds - missingNumbers.length);
        for (let k = 0; k < take; k++) {
          const val = gapStart + k;
          missingNumbers.push(val);
          missingIds.push(formatSequenceId(prefix, val, padWidth));
        }
      }
    }
    cursor = n + 1;
  }

  return {
    prefix,
    padWidth,
    minNumber,
    maxNumber,
    rangeStart,
    totalMissing,
    missingNumbers,
    missingIds,
    missingRanges,
  };
}

/**
 * Ensures any imported numeric/patient ID has "PAT" before the number.
 * - "42" -> "PAT42"
 * - "0042" -> "PAT0042"
 * - "pat12" -> "PAT12"
 * - "PAT-0042" -> "PAT-0042"
 * - "REG-0005" -> "PAT0005"
 * - Non-numeric text without digits is returned trimmed/uppercase.
 */
export function normalizeImportedPatientId(rawId: string): string {
  const trimmed = String(rawId || '').trim();
  if (!trimmed) return '';

  // Pure numeric ID -> put PAT directly before the number
  if (/^\d+$/.test(trimmed)) {
    return `PAT${trimmed}`;
  }

  // Already starts with PAT (optional separator -, _, space) + digits
  const patMatch = trimmed.match(/^PAT([-_\s]?)(\d+)$/i);
  if (patMatch) {
    const sep = patMatch[1] === '-' ? '-' : '';
    return `PAT${sep}${patMatch[2]}`;
  }

  // Any other prefix + trailing digits -> replace prefix with PAT before number
  const otherNumMatch = trimmed.match(/^(.*?)(\d+)$/);
  if (otherNumMatch) {
    return `PAT${otherNumMatch[2]}`;
  }

  return trimmed.toUpperCase();
}

export function extractPatientNumericSuffix(patientId: string): number {
  const trimmed = (patientId || '').trim();
  const patMatch = trimmed.match(/^PAT[-_\s]?(\d+)$/i);
  if (patMatch) return parseInt(patMatch[1], 10) || 0;
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10) || 0;
  return 0;
}

export function formatPatientId(num: number, prefix = 'PAT', padWidth = 0): string {
  const numStr = padWidth > 0 ? String(num).padStart(padWidth, '0') : String(num);
  return `${prefix}${numStr}`;
}

/**
 * Generates the next unique patient ID continuing from the highest existing
 * PAT / numeric series (preserving the prefix/padding style of the highest ID).
 * Never backfills gaps.
 */
export function generateNextPatientId(existingIds: Iterable<string>): string {
  let maxNum = 0;
  let bestPrefix = 'PAT-';
  let bestPadWidth = 4;
  const used = new Set<string>();

  for (const id of existingIds) {
    const trimmed = String(id || '').trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());

    const patMatch = trimmed.match(/^PAT([-_\s]?)(\d+)$/i);
    if (patMatch) {
      const digits = patMatch[2];
      const n = parseInt(digits, 10) || 0;
      if (n > maxNum) {
        maxNum = n;
        bestPrefix = patMatch[1] === '-' ? 'PAT-' : 'PAT';
        bestPadWidth = digits.length > 1 && digits.startsWith('0') ? digits.length : 0;
      }
      continue;
    }

    if (/^\d+$/.test(trimmed)) {
      const n = parseInt(trimmed, 10) || 0;
      if (n > maxNum) {
        maxNum = n;
        bestPrefix = 'PAT';
        bestPadWidth = trimmed.length > 1 && trimmed.startsWith('0') ? trimmed.length : 0;
      }
    }
  }

  let candidate = maxNum + 1;
  while (used.has(formatPatientId(candidate, bestPrefix, bestPadWidth).toUpperCase())) {
    candidate += 1;
  }
  return formatPatientId(candidate, bestPrefix, bestPadWidth);
}

export function generateNextFamilyId(existingIds: Iterable<string>): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const match = trimmed.match(/^FAM-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10) || 0;
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`FAM-${String(candidate).padStart(3, '0')}`)) {
    candidate += 1;
  }
  return `FAM-${String(candidate).padStart(3, '0')}`;
}

export function generateNextTrashId(): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `TRSH-${Date.now()}-${rand}`;
}

export function findDuplicatePatientId(
  patients: Patient[],
  candidateId: string,
  excludePatientId?: string
): Patient | null {
  const target = candidateId.trim().toUpperCase();
  if (!target) return null;
  const exclude = excludePatientId ? excludePatientId.trim().toUpperCase() : '';
  for (const p of patients) {
    const pid = p.patientId.trim().toUpperCase();
    if (exclude && pid === exclude) continue;
    if (pid === target) return p;
  }
  return null;
}

/**
 * Pure RFC-4180 CSV parser that keeps every cell strictly as a string
 * (preserving leading zeros and '+' prefixes in phone numbers).
 */
export function parseCsvText(csvText: string): { headers: string[]; rows: RawImportRow[] } {
  const text = csvText.replace(/^\uFEFF/, '');
  const table: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        table.push(row);
        row = [];
        cell = '';
        i += 1;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        table.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    table.push(row);
  }

  const nonEmpty = table.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = nonEmpty[0].map((h, idx) => h.trim() || `Column ${idx + 1}`);
  const rows: RawImportRow[] = nonEmpty.slice(1).map((r, i) => {
    const rawObj: Record<string, string> = {};
    headers.forEach((h, colIdx) => {
      rawObj[h] = r[colIdx] !== undefined ? String(r[colIdx]) : '';
    });
    return { rowIndex: i + 2, raw: rawObj };
  });

  return { headers, rows };
}

export function validateImportRows(params: {
  rawRows: RawImportRow[];
  mapping: ImportColumnMapping;
  existingPatients: Patient[];
  categoryOverrides: Record<string, PatientCategory>;
  duplicateResolution: DuplicateResolution;
  rowActionOverrides?: Record<number, 'import' | 'update' | 'skip'>;
}): ValidatedImportRow[] {
  const {
    rawRows,
    mapping,
    existingPatients,
    categoryOverrides,
    duplicateResolution,
    rowActionOverrides = {},
  } = params;

  const existingById = new Map<string, Patient>();
  const existingByPhone = new Map<string, Patient>();
  const allReservedIds = new Set<string>();

  for (const p of existingPatients) {
    const key = p.patientId.trim().toUpperCase();
    existingById.set(key, p);
    allReservedIds.add(key);
    for (const ph of [p.phone1, p.phone2, p.phone3]) {
      const digits = ph.replace(/\D/g, '');
      if (digits.length >= 7) existingByPhone.set(digits, p);
    }
  }

  // First collect all explicitly provided IDs (normalized with PAT prefix) so auto-generated IDs never collide with them
  const fileIdCounts = new Map<string, number>();
  for (const r of rawRows) {
    const rawIdVal = mapping.patientId ? (r.raw[mapping.patientId] || '').trim() : '';
    if (rawIdVal) {
      const normalized = normalizeImportedPatientId(rawIdVal);
      const upper = normalized.toUpperCase();
      allReservedIds.add(upper);
      fileIdCounts.set(upper, (fileIdCounts.get(upper) || 0) + 1);
    }
  }

  const seenFileIds = new Set<string>();
  const validated: ValidatedImportRow[] = [];

  for (const r of rawRows) {
    const errors: string[] = [];
    const warnings: string[] = [];

    const origId = mapping.patientId ? (r.raw[mapping.patientId] || '').trim() : '';
    const patientName = mapping.patientName ? (r.raw[mapping.patientName] || '').trim() : '';
    const rawCategory = mapping.category ? (r.raw[mapping.category] || '').trim() : '';
    const phone1 = mapping.phone1 ? normalizePhoneText(r.raw[mapping.phone1]) : '';
    const phone2 = mapping.phone2 ? normalizePhoneText(r.raw[mapping.phone2]) : '';
    const phone3 = mapping.phone3 ? normalizePhoneText(r.raw[mapping.phone3]) : '';
    const additionalPhones = mapping.additionalPhones
      ? normalizePhoneText(r.raw[mapping.additionalPhones])
      : '';
    const emailAddress = mapping.emailAddress ? (r.raw[mapping.emailAddress] || '').trim() : '';
    const rawDob = mapping.dob ? (r.raw[mapping.dob] || '').trim() : '';
    const dob = normalizeDobText(rawDob);
    const address = mapping.address ? (r.raw[mapping.address] || '').trim() : '';
    const addedDate = mapping.addedDate ? (r.raw[mapping.addedDate] || '').trim() : '';
    const updatedDate = mapping.updatedDate ? (r.raw[mapping.updatedDate] || '').trim() : '';
    const rawStatus = mapping.status ? (r.raw[mapping.status] || '').trim() : '';

    // Name check
    if (!patientName) {
      errors.push('Missing patient name');
    }

    if (rawDob && !dob) {
      warnings.push(`Could not parse DOB "${rawDob}" — left blank`);
    }

    // ID handling: always prefix imported numeric IDs with PAT; generate continuing series when missing
    let resolvedPatientId = '';
    let idWasGenerated = false;
    let idWasPrefixed = false;
    let isDuplicateId = false;
    let isDuplicateInFile = false;

    if (!origId) {
      resolvedPatientId = generateNextPatientId(allReservedIds);
      allReservedIds.add(resolvedPatientId.toUpperCase());
      idWasGenerated = true;
      warnings.push('Missing ID — auto-generated ' + resolvedPatientId);
    } else {
      resolvedPatientId = normalizeImportedPatientId(origId);
      if (resolvedPatientId.toUpperCase() !== origId.toUpperCase()) {
        idWasPrefixed = true;
      }
      const upper = resolvedPatientId.toUpperCase();
      if (existingById.has(upper)) {
        isDuplicateId = true;
      }
      if (seenFileIds.has(upper)) {
        isDuplicateInFile = true;
        errors.push(`Duplicate Patient ID "${resolvedPatientId}" appears multiple times in file`);
      }
      seenFileIds.add(upper);
    }

    // Category mapping check (Ortho, General, or Aligner)
    const category = normalizeCategory(rawCategory, categoryOverrides);
    if (!rawCategory) {
      errors.push('Missing category (select Ortho, General, or Aligner)');
    } else if (!category) {
      errors.push(`Unknown category "${rawCategory}" — map to Ortho, General, or Aligner`);
    }

    // Status normalization
    const statusInfo = normalizeStatus(rawStatus);
    if (!statusInfo.valid) {
      warnings.push(`Unrecognized status "${rawStatus}" — defaulted to Active`);
    } else if (statusInfo.missing) {
      warnings.push('Missing status — defaulted to Active');
    }

    // Phone format checks
    if (!phone1) {
      warnings.push('Primary phone number is empty');
    } else if (!isValidPhoneFormat(phone1)) {
      errors.push(`Invalid Phone 1 format: "${phone1}"`);
    }
    if (phone2 && !isValidPhoneFormat(phone2)) {
      errors.push(`Invalid Phone 2 format: "${phone2}"`);
    }
    if (phone3 && !isValidPhoneFormat(phone3)) {
      errors.push(`Invalid Phone 3 format: "${phone3}"`);
    }
    if (emailAddress && !isValidEmailFormat(emailAddress)) {
      warnings.push(`Check Email Address format: "${emailAddress}"`);
    }

    // Possible duplicate match by phone + name (informational only — never auto-merges!)
    let possibleDuplicateNamePhone: string | null = null;
    if (!isDuplicateId && phone1) {
      const digits = phone1.replace(/\D/g, '');
      const phoneMatch = digits.length >= 7 ? existingByPhone.get(digits) : undefined;
      if (phoneMatch) {
        possibleDuplicateNamePhone = `Shares phone with ${phoneMatch.patientId} (${phoneMatch.patientName})`;
        warnings.push(possibleDuplicateNamePhone);
      }
    }

    // Determine default action
    let action: 'import' | 'update' | 'skip' = 'import';
    if (errors.length > 0) {
      action = 'skip';
    } else if (isDuplicateId) {
      if (rowActionOverrides[r.rowIndex]) {
        action = rowActionOverrides[r.rowIndex];
      } else if (duplicateResolution === 'update') {
        action = 'update';
      } else {
        action = 'skip';
      }
    }

    validated.push({
      rowIndex: r.rowIndex,
      originalPatientId: origId,
      resolvedPatientId,
      idWasGenerated,
      idWasPrefixed,
      patientName,
      rawCategory,
      category,
      phone1,
      phone2,
      phone3,
      additionalPhones,
      emailAddress,
      dob,
      address,
      addedDate,
      updatedDate,
      rawStatus,
      status: statusInfo.status,
      errors,
      warnings,
      isDuplicateId,
      isDuplicateInFile,
      possibleDuplicateNamePhone,
      action,
      raw: r.raw,
    });
  }

  return validated;
}

export function summarizeImport(rows: ValidatedImportRow[]): ImportSummary {
  let valid = 0;
  let invalid = 0;
  let duplicates = 0;
  let toImport = 0;
  let toUpdate = 0;
  let toSkip = 0;

  for (const r of rows) {
    if (r.errors.length > 0) {
      invalid += 1;
    } else {
      valid += 1;
    }
    if (r.isDuplicateId || r.isDuplicateInFile) {
      duplicates += 1;
    }
    if (r.action === 'import') toImport += 1;
    else if (r.action === 'update') toUpdate += 1;
    else toSkip += 1;
  }

  return {
    total: rows.length,
    valid,
    invalid,
    duplicates,
    toImport,
    toUpdate,
    toSkip,
  };
}

export function getUnmappedCategories(
  rawRows: RawImportRow[],
  categoryColumn: string,
  overrides: Record<string, PatientCategory>
): string[] {
  if (!categoryColumn) return [];
  const unknown = new Set<string>();
  for (const r of rawRows) {
    const raw = (r.raw[categoryColumn] || '').trim();
    if (!raw) continue;
    if (!normalizeCategory(raw, overrides)) {
      unknown.add(raw);
    }
  }
  return Array.from(unknown).sort();
}

export function getAllPatientPhones(patient: Patient): string[] {
  const list: string[] = [];
  if (patient.phone1) list.push(patient.phone1);
  if (patient.phone2) list.push(patient.phone2);
  if (patient.phone3) list.push(patient.phone3);
  if (patient.additionalPhones) {
    patient.additionalPhones
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((p) => list.push(p));
  }
  return list;
}

export function matchesPatientSearch(
  patient: Patient,
  query: string,
  familyName?: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (patient.patientId.toLowerCase().includes(q)) return true;
  if (patient.patientName.toLowerCase().includes(q)) return true;
  if (patient.emailAddress && patient.emailAddress.toLowerCase().includes(q)) return true;
  if (patient.address && patient.address.toLowerCase().includes(q)) return true;
  if (familyName && familyName.toLowerCase().includes(q)) return true;
  const qDigits = q.replace(/\D/g, '');
  const phones = getAllPatientPhones(patient);
  return phones.some((ph) => {
    if (ph.toLowerCase().includes(q)) return true;
    if (qDigits.length >= 3 && ph.replace(/\D/g, '').includes(qDigits)) return true;
    return false;
  });
}

function escapeCsvCell(val: string): string {
  const str = String(val ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildErrorReportCsv(rows: ValidatedImportRow[]): string {
  const rejected = rows.filter((r) => r.errors.length > 0 || (r.isDuplicateId && r.action === 'skip'));
  const headers = [
    'Row',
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
    'Issue',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rejected) {
    const issue =
      r.errors.length > 0
        ? r.errors.join('; ')
        : 'Skipped duplicate Patient ID';
    lines.push(
      [
        String(r.rowIndex),
        r.originalPatientId || r.resolvedPatientId,
        r.patientName,
        r.rawCategory,
        r.rawStatus || r.status,
        r.phone1,
        r.phone2,
        r.phone3,
        r.additionalPhones,
        r.emailAddress,
        r.addedDate,
        r.updatedDate,
        r.address,
        r.dob,
        issue,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export function buildPatientsExportMatrix(
  patients: Patient[],
  familiesById?: Map<string, string>,
  includeMetadataCols = true
): string[][] {
  const headers: string[] = includeMetadataCols
    ? [...PATIENT_FULL_HEADERS, 'Age', 'Family Name']
    : [...PATIENT_EXCEL_HEADERS, 'DOB'];
  const rows: string[][] = [headers];
  for (const p of patients) {
    const base = [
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
    ];
    if (includeMetadataCols) {
      base.push(
        p.familyId || '',
        p.dob ? formatAgeFromDob(p.dob) : '',
        p.familyId && familiesById ? familiesById.get(p.familyId.trim().toUpperCase()) || '' : ''
      );
    }
    rows.push(base);
  }
  return rows;
}

export function buildPatientsTemplateMatrix(todayStr: string): string[][] {
  return [
    [...PATIENT_EXCEL_HEADERS, 'DOB'],
    [
      'PAT1',
      'Sample Patient Name',
      'General',
      'Active',
      '03001234567',
      '03011234567',
      '',
      '',
      'patient@example.com',
      todayStr,
      todayStr,
      'Street 1, Model Town, Lahore',
      '1995-05-15',
    ],
  ];
}

export function buildPatientsBackupCsv(
  patients: Patient[],
  familiesById?: Map<string, string>
): string {
  const matrix = buildPatientsExportMatrix(patients, familiesById, true);
  return matrix.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}
