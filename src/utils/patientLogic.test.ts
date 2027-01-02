import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PATIENT_EXCEL_HEADERS,
  autoMapImportHeaders,
  buildErrorReportCsv,
  buildPatientsBackupCsv,
  buildPatientsTemplateMatrix,
  calculateAgeFromDob,
  comparePatientIds,
  findDuplicatePatientId,
  findMissingPatientIds,
  formatAgeFromDob,
  generateNextFamilyId,
  generateNextPatientId,
  isValidEmailFormat,
  matchesPatientSearch,
  normalizeCategory,
  normalizeDobText,
  normalizeImportedPatientId,
  normalizePhoneText,
  parseCsvText,
  summarizeImport,
  validateImportRows,
} from './patientLogic';
import type { Patient } from '../types';

const sampleExisting: Patient[] = [
  {
    patientId: 'PAT-0001',
    patientName: 'Ahmed Khan',
    category: 'Ortho',
    phone1: '03001234567',
    phone2: '03219876543',
    phone3: '',
    additionalPhones: '',
    status: 'Active',
    emailAddress: 'ahmed.khan@example.com',
    address: 'Block B, Gulberg, Lahore',
    addedDate: '2026-01-10',
    updatedDate: '2026-01-10',
  },
  {
    patientId: 'PAT-0042',
    patientName: 'Sara Ali',
    category: 'General',
    phone1: '+923331112223',
    phone2: '',
    phone3: '',
    additionalPhones: '04235761234',
    status: 'Inactive',
    addedDate: '2026-02-15',
    updatedDate: '2026-03-01',
  },
];

test('normalizeImportedPatientId always puts PAT before numbers without doubling', () => {
  assert.equal(normalizeImportedPatientId(''), '');
  assert.equal(normalizeImportedPatientId('42'), 'PAT42');
  assert.equal(normalizeImportedPatientId('0042'), 'PAT0042');
  assert.equal(normalizeImportedPatientId('pat12'), 'PAT12');
  assert.equal(normalizeImportedPatientId('PAT 5'), 'PAT5');
  assert.equal(normalizeImportedPatientId('PAT-0042'), 'PAT-0042');
  assert.equal(normalizeImportedPatientId('REG-0005'), 'PAT0005');
  assert.equal(normalizeImportedPatientId('CUSTOM'), 'CUSTOM');
});

test('generateNextPatientId continues highest PAT or numeric series and never backfills gaps', () => {
  assert.equal(generateNextPatientId([]), 'PAT-0001');
  assert.equal(generateNextPatientId(['PAT-0001', 'PAT-0042']), 'PAT-0043');
  assert.equal(generateNextPatientId(['PAT-0002', 'PAT-0005']), 'PAT-0006');
  assert.equal(generateNextPatientId(['EXT-900', 'PAT-0005']), 'PAT-0006');
  assert.equal(generateNextPatientId(['PAT1', 'PAT150']), 'PAT151');
  assert.equal(generateNextPatientId(['PAT0001', 'PAT0042']), 'PAT0043');
  assert.equal(generateNextPatientId(['1', '120']), 'PAT121');
});

test('normalizeDobText, calculateAgeFromDob, and formatAgeFromDob handle common formats and boundaries', () => {
  assert.equal(normalizeDobText('1995-03-15'), '1995-03-15');
  assert.equal(normalizeDobText('15/03/1995'), '1995-03-15');
  assert.equal(normalizeDobText('03/25/1995'), '1995-03-25');
  assert.equal(normalizeDobText('15 Mar 1998'), '1998-03-15');
  assert.equal(normalizeDobText('2020-02-31'), '');
  assert.equal(normalizeDobText('not-a-date'), '');

  assert.equal(calculateAgeFromDob('1998-03-15', '2027-01-02'), 28);
  assert.equal(calculateAgeFromDob('1998-01-02', '2027-01-02'), 29);
  assert.equal(calculateAgeFromDob('2027-05-01', '2027-01-02'), null);

  assert.equal(formatAgeFromDob('1998-03-15', '2027-01-02'), '28 yrs');
  assert.equal(formatAgeFromDob('2025-11-01', '2027-01-02'), '1 yr');
  assert.equal(formatAgeFromDob('2026-06-15', '2027-01-02'), '6 mos');
  assert.equal(formatAgeFromDob('2026-12-20', '2027-01-02'), '< 1 mo');
  assert.equal(formatAgeFromDob('', '2027-01-02'), '');
});

test('normalizeCategory maps to Ortho, General, or Aligner and flags unknown values', () => {
  assert.equal(normalizeCategory('Ortho'), 'Ortho');
  assert.equal(normalizeCategory('Orthodontics'), 'Ortho');
  assert.equal(normalizeCategory('Orthodontic'), 'Ortho');
  assert.equal(normalizeCategory('Aligner'), 'Aligner');
  assert.equal(normalizeCategory('aligners'), 'Aligner');
  assert.equal(normalizeCategory('Clear Aligner'), 'Aligner');
  assert.equal(normalizeCategory('Invisalign'), 'Aligner');
  assert.equal(normalizeCategory('General Dentistry'), 'General');
  assert.equal(normalizeCategory('General Patient'), 'General');
  assert.equal(normalizeCategory('Endodontics'), null);
  assert.equal(normalizeCategory('Endodontics', { Endodontics: 'Aligner' }), 'Aligner');
});

test('normalizePhoneText preserves leading zeros and international prefixes', () => {
  assert.equal(normalizePhoneText('03001234567'), '03001234567');
  assert.equal(normalizePhoneText('+92 300 1234567'), '+92 300 1234567');
  assert.equal(normalizePhoneText('="03001234567"'), '03001234567');
  assert.equal(normalizePhoneText("'03009998887"), '03009998887');
});

test('autoMapImportHeaders recognizes common spreadsheet column variations', () => {
  const mapping = autoMapImportHeaders([
    'Registration Number',
    'Full Name',
    'Patient Type',
    'Mobile',
    'Secondary Phone',
    'Alternate Phone',
    'Other Phone Numbers',
    'Patient Status',
  ]);
  assert.equal(mapping.patientId, 'Registration Number');
  assert.equal(mapping.patientName, 'Full Name');
  assert.equal(mapping.category, 'Patient Type');
  assert.equal(mapping.phone1, 'Mobile');
  assert.equal(mapping.phone2, 'Secondary Phone');
  assert.equal(mapping.phone3, 'Alternate Phone');
  assert.equal(mapping.additionalPhones, 'Other Phone Numbers');
  assert.equal(mapping.status, 'Patient Status');
});

test('parseCsvText handles quotes, commas, and preserves phone leading zeros', () => {
  const csv = [
    'ID,Name,Category,Phone,Phone 2,Status',
    'PAT-1001,"Bilal, Raza",Orthodontics,03001112223,03214445556,Active',
    'PAT-1002,Ayesha Malik,General Dentistry,+923007778889,,Inactive',
  ].join('\n');
  const parsed = parseCsvText(csv);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].raw.Name, 'Bilal, Raza');
  assert.equal(parsed.rows[0].raw.Phone, '03001112223');
  assert.equal(parsed.rows[1].raw.Phone, '+923007778889');
});

test('bulk import validation handles 150 patients, prefixes IDs with PAT, parses DOB, flags duplicates & unknown categories', () => {
  const lines = ['Patient ID,Patient Name,Category,Phone,Status,DOB'];
  // 1 existing duplicate ID
  lines.push('PAT-0001,Ahmed Khan Updated,Ortho,03001234567,Active,1995-05-10');
  // 1 unknown category row
  lines.push('CUSTOM-900,Unknown Cat Patient,Implants,03005556667,Active,');
  // 1 missing ID row (should auto-generate continuing from highest PAT series -> PAT0148)
  lines.push(',Auto ID Patient,General,03009998887,Active,15/03/1998');
  // 147 valid patients with REG-0001..REG-0147 -> normalized to PAT0001..PAT0147
  for (let i = 1; i <= 147; i++) {
    const id = `REG-${String(i).padStart(4, '0')}`;
    const cat = i % 2 === 0 ? 'Orthodontic' : 'General Patient';
    const status = i % 5 === 0 ? 'Inactive' : 'Active';
    lines.push(`${id},Patient ${i},${cat},0300${String(1000000 + i)},${status},1990-01-01`);
  }

  const parsed = parseCsvText(lines.join('\n'));
  const mapping = autoMapImportHeaders(parsed.headers);
  assert.equal(mapping.dob, 'DOB');

  const validated = validateImportRows({
    rawRows: parsed.rows,
    mapping,
    existingPatients: sampleExisting,
    categoryOverrides: {},
    duplicateResolution: 'skip',
  });

  const summary = summarizeImport(validated);
  assert.equal(summary.total, 150);
  assert.equal(summary.duplicates, 1); // PAT-0001
  assert.equal(summary.invalid, 1); // CUSTOM-900 unknown category
  assert.equal(summary.toImport, 148); // 147 PAT0xxx + 1 auto-generated
  assert.equal(summary.toSkip, 2); // duplicate + invalid

  // Verify imported IDs are prefixed with PAT
  const firstReg = validated.find((r) => r.originalPatientId === 'REG-0001');
  assert.equal(firstReg?.resolvedPatientId, 'PAT0001');
  assert.equal(firstReg?.idWasPrefixed, true);
  assert.equal(firstReg?.idWasGenerated, false);
  assert.equal(firstReg?.phone1, '03001000001');
  assert.equal(firstReg?.category, 'General');

  // Verify missing ID auto-generated continuing after highest series (PAT900 from CUSTOM-900 -> PAT901)
  const autoRow = validated.find((r) => r.patientName === 'Auto ID Patient');
  assert.equal(autoRow?.idWasGenerated, true);
  assert.equal(autoRow?.resolvedPatientId, 'PAT901');
  assert.equal(autoRow?.dob, '1998-03-15');

  // Verify error report includes rejected row
  const errCsv = buildErrorReportCsv(validated);
  assert.ok(errCsv.includes('PAT900') || errCsv.includes('CUSTOM-900'));
  assert.ok(errCsv.includes('Unknown category'));
});

test('matchesPatientSearch searches by ID, name, family name, and any phone number', () => {
  assert.equal(matchesPatientSearch(sampleExisting[0], 'PAT-0001'), true);
  assert.equal(matchesPatientSearch(sampleExisting[0], 'ahmed'), true);
  assert.equal(matchesPatientSearch(sampleExisting[0], '03219876543'), true);
  assert.equal(matchesPatientSearch(sampleExisting[1], '04235761234'), true);
  assert.equal(matchesPatientSearch(sampleExisting[0], 'Khan Family', 'Khan Family'), true);
  assert.equal(matchesPatientSearch(sampleExisting[0], '999999'), false);
});

test('findDuplicatePatientId catches case-insensitive collisions and honors exclusions', () => {
  assert.equal(findDuplicatePatientId(sampleExisting, 'pat-0042')?.patientName, 'Sara Ali');
  assert.equal(findDuplicatePatientId(sampleExisting, 'PAT-0042', 'PAT-0042'), null);
  assert.equal(findDuplicatePatientId(sampleExisting, 'PAT-9999'), null);
});

test('generateNextFamilyId sequences properly', () => {
  assert.equal(generateNextFamilyId([]), 'FAM-001');
  assert.equal(generateNextFamilyId(['FAM-001', 'FAM-009']), 'FAM-010');
});

test('comparePatientIds sorts numerically regardless of zero-padding or PAT hyphen', () => {
  const ids = ['PAT-0002', 'PAT100', 'PAT-0010', 'PAT1'];
  const desc = [...ids].sort((a, b) => -comparePatientIds(a, b));
  assert.deepEqual(desc, ['PAT100', 'PAT-0010', 'PAT-0002', 'PAT1']);

  const plain = ['9', '100', '2', '25'];
  assert.deepEqual(
    [...plain].sort((a, b) => -comparePatientIds(a, b)),
    ['100', '25', '9', '2']
  );
});

test('findMissingPatientIds detects gaps and formats ranges cleanly', () => {
  assert.equal(findMissingPatientIds([]).totalMissing, 0);
  assert.equal(findMissingPatientIds(['PAT-0001', 'PAT-0002', 'PAT-0003']).totalMissing, 0);

  const gapped = findMissingPatientIds(['PAT-0002', 'PAT-0003', 'PAT-0007', 'PAT-0009']);
  assert.equal(gapped.totalMissing, 5);
  assert.deepEqual(gapped.missingIds, ['PAT-0001', 'PAT-0004', 'PAT-0005', 'PAT-0006', 'PAT-0008']);
  assert.deepEqual(gapped.missingRanges, ['PAT-0001', 'PAT-0004 – PAT-0006', 'PAT-0008']);

  const patUnpadded = findMissingPatientIds(['PAT1', 'PAT2', 'PAT10']);
  assert.equal(patUnpadded.totalMissing, 7);
  assert.deepEqual(patUnpadded.missingRanges, ['PAT3 – PAT9']);

  const plain = findMissingPatientIds(['1', '2', '5']);
  assert.equal(plain.totalMissing, 2);
  assert.deepEqual(plain.missingIds, ['3', '4']);
  assert.deepEqual(plain.missingRanges, ['3 – 4']);

  // High starting sequence (> 50) starts gap check at minNumber instead of 1
  const highStart = findMissingPatientIds(['PAT-1001', 'PAT-1004']);
  assert.equal(highStart.rangeStart, 1001);
  assert.equal(highStart.totalMissing, 2);
  assert.deepEqual(highStart.missingIds, ['PAT-1002', 'PAT-1003']);
});

test('autoMapImportHeaders matches the exact 12-column Excel format', () => {
  const mapping = autoMapImportHeaders([...PATIENT_EXCEL_HEADERS]);
  assert.equal(mapping.patientId, 'Patient ID');
  assert.equal(mapping.patientName, 'Patient Name');
  assert.equal(mapping.category, 'Category');
  assert.equal(mapping.status, 'Status');
  assert.equal(mapping.phone1, 'Phone 1');
  assert.equal(mapping.phone2, 'Phone 2');
  assert.equal(mapping.phone3, 'Phone 3');
  assert.equal(mapping.additionalPhones, 'Other Phone Number');
  assert.equal(mapping.emailAddress, 'Email Address');
  assert.equal(mapping.addedDate, 'Added Date');
  assert.equal(mapping.updatedDate, 'Updated Date');
  assert.equal(mapping.address, 'Address');
});

test('isValidEmailFormat allows empty and valid emails, flags malformed emails', () => {
  assert.equal(isValidEmailFormat(''), true);
  assert.equal(isValidEmailFormat('patient@clinic.com'), true);
  assert.equal(isValidEmailFormat('not-an-email'), false);
  assert.equal(isValidEmailFormat('bad@domain'), false);
});

test('buildPatientsTemplateMatrix uses 12 Excel columns plus DOB and includes sample row', () => {
  const matrix = buildPatientsTemplateMatrix('2027-01-02');
  assert.deepEqual(matrix[0], [...PATIENT_EXCEL_HEADERS, 'DOB']);
  assert.equal(matrix.length, 2);
  assert.equal(matrix[1].length, 13);
  assert.equal(matrix[1][0], 'PAT1');
  assert.equal(matrix[1][9], '2027-01-02');
  assert.equal(matrix[1][10], '2027-01-02');
  assert.equal(matrix[1][12], '1995-05-15');
});

test('matchesPatientSearch searches by email and address as well as ID/name/phone', () => {
  assert.equal(matchesPatientSearch(sampleExisting[0], 'ahmed.khan@'), true);
  assert.equal(matchesPatientSearch(sampleExisting[0], 'gulberg'), true);
});

test('buildPatientsBackupCsv includes DOB, Family ID, Age, and Family Name after the 12 Excel columns', () => {
  const families = new Map<string, string>([
    ['FAM-001', 'Khan Family'],
  ]);
  const patientsWithFamily: Patient[] = [
    { ...sampleExisting[0], dob: '1998-03-15', familyId: 'FAM-001' },
    sampleExisting[1],
  ];
  const csv = buildPatientsBackupCsv(patientsWithFamily, families);
  const [header, firstRow] = csv.split('\r\n');
  assert.equal(
    header,
    'Patient ID,Patient Name,Category,Status,Phone 1,Phone 2,Phone 3,Other Phone Number,Email Address,Added Date,Updated Date,Address,DOB,Family ID,Age,Family Name'
  );
  assert.ok(firstRow.includes('ahmed.khan@example.com'));
  assert.ok(firstRow.includes('Block B, Gulberg, Lahore'));
  assert.ok(firstRow.includes('1998-03-15'));
  assert.ok(firstRow.includes('FAM-001'));
  assert.ok(firstRow.includes('Khan Family'));
});

