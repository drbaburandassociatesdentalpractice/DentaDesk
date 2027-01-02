import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HEADERS,
  isLegacyPatientsHeader,
  patientToRow,
  rowToPatient,
  rowToPatientLegacy,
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

test('rowToPatientLegacy -> patientToRow -> rowToPatient migrates losslessly with leading zeros', () => {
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
    'OLD-44',
    'FAM-007',
  ]);
  const roundTripped = rowToPatient(migratedRow);
  assert.deepEqual(roundTripped, parsed);
});
