import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEADERS,
  isLegacyPatientsHeader,
  isPatientsWithFamilyAtColMHeader,
  isPatientsWithOldIdHeader,
  patientToRow,
  rowToPatient,
  rowToPatientLegacy,
  rowToPatientWithFamilyColM,
  rowToPatientWithOldId,
} from './googleWorkspace';

test('isLegacyPatientsHeader distinguishes old and new PATIENTS header layouts', () => {
  const legacyHeader = [
    'Patient ID',
    'Patient Name',
    'Category',
    'Phone 1',
    'Phone 2',
    'Phone 3',
    'Additional Phone Numbers',
    'Status',
    'Added Date',
    'Updated Date',
    'Old ID number',
    'Family ID',
  ];
  assert.equal(isLegacyPatientsHeader(legacyHeader), true);
  assert.equal(isLegacyPatientsHeader([...HEADERS.PATIENTS]), false);
  assert.equal(isLegacyPatientsHeader([...HEADERS.PATIENTS].slice(0, 12)), false);
  assert.equal(isLegacyPatientsHeader([]), false);
});

test('rowToPatientLegacy -> patientToRow -> rowToPatient migrates losslessly to 14 columns', () => {
  const legacyRow = [
    'PAT-0101',
    'Zainab Tariq',
    'Ortho',
    "'03001234567",
    '03219876543',
    '+923331112223',
    '04235761234',
    'Inactive',
    '2026-03-01',
    '2026-04-15',
    'OLD-44',
    'FAM-007',
  ];
  const parsed = rowToPatientLegacy(legacyRow);
  assert.ok(parsed);
  const migratedRow = patientToRow(parsed);
  assert.equal(migratedRow.length, 14);
  assert.deepEqual(migratedRow, [
    'PAT-0101',
    'Zainab Tariq',
    'Ortho',
    'Inactive',
    '03001234567',
    '03219876543',
    '+923331112223',
    '04235761234',
    '',
    '2026-03-01',
    '2026-04-15',
    '',
    '',
    'FAM-007',
  ]);
  const roundTripped = rowToPatient(migratedRow);
  assert.deepEqual(roundTripped, { ...parsed, dob: '' });
});

test('isPatientsWithOldIdHeader + rowToPatientWithOldId drops Old ID and keeps Family ID & Aligner category', () => {
  const oldIdHeader = [
    ...HEADERS.PATIENTS.slice(0, 12),
    'Old ID number',
    'Family ID',
  ];
  assert.equal(isPatientsWithOldIdHeader(oldIdHeader), true);
  assert.equal(isPatientsWithOldIdHeader([...HEADERS.PATIENTS]), false);

  const row14 = [
    'PAT-0205',
    'Hassan Raza',
    'Aligner',
    'Active',
    "'03007778889",
    '',
    '',
    '',
    'hassan@example.com',
    '2026-05-01',
    '2026-05-02',
    'DHA Phase 6',
    'OLD-205',
    'FAM-012',
  ];
  const parsed = rowToPatientWithOldId(row14);
  assert.ok(parsed);
  assert.equal(parsed.category, 'Aligner');
  assert.equal(parsed.familyId, 'FAM-012');
  const migrated = patientToRow(parsed);
  assert.equal(migrated.length, 14);
  assert.equal(migrated[12], '');
  assert.equal(migrated[13], 'FAM-012');
  assert.deepEqual(rowToPatient(migrated), parsed);
});

test('isPatientsWithFamilyAtColMHeader + rowToPatientWithFamilyColM shifts Family ID to col N and inserts empty DOB at col M', () => {
  const prev13Header = [
    ...HEADERS.PATIENTS.slice(0, 12),
    'Family ID',
  ];
  assert.equal(isPatientsWithFamilyAtColMHeader(prev13Header), true);
  assert.equal(isPatientsWithFamilyAtColMHeader([...HEADERS.PATIENTS]), false);

  const row13 = [
    'PAT150',
    'Amina Saeed',
    'Aligner',
    'Active',
    "'03005554443",
    '',
    '',
    '',
    'amina@example.com',
    '2026-06-01',
    '2026-06-02',
    'Model Town',
    'FAM-021',
  ];
  const parsed = rowToPatientWithFamilyColM(row13);
  assert.ok(parsed);
  assert.equal(parsed.dob, '');
  assert.equal(parsed.familyId, 'FAM-021');
  const migrated = patientToRow(parsed);
  assert.equal(migrated.length, 14);
  assert.equal(migrated[12], '');
  assert.equal(migrated[13], 'FAM-021');

  // Verify DOB persists in round trip
  const withDob = { ...parsed, dob: '1997-08-22' };
  const rowWithDob = patientToRow(withDob);
  assert.equal(rowWithDob[12], '1997-08-22');
  assert.deepEqual(rowToPatient(rowWithDob), withDob);
});
