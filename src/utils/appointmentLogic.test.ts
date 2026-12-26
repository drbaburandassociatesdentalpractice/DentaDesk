import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarEventTitle,
  computePatientStats,
  detectPendingAlerts,
  generateNextAppointmentId,
  isAppointmentMissed,
  zonedDateTimeToUtcMs,
} from './appointmentLogic';
import type { Appointment, Patient } from '../types';

const tz = 'Asia/Karachi';

const patient: Patient = {
  patientId: 'PAT-0001',
  patientName: 'Ahmed',
  category: 'Ortho',
  phone1: '03001234567',
  phone2: '',
  phone3: '',
  additionalPhones: '',
  status: 'Active',
  addedDate: '2026-12-01',
  updatedDate: '2026-12-01',
};

function makeAppt(overrides: Partial<Appointment>): Appointment {
  return {
    appointmentId: 'APT-0001',
    patientId: 'PAT-0001',
    patientName: 'Ahmed',
    doctorId: 'DOC-001',
    doctorName: 'Dr. Babur',
    date: '2026-12-26',
    time: '17:00',
    durationMinutes: 30,
    status: 'Upcoming',
    notes: '',
    createdDate: '2026-12-20T10:00:00Z',
    updatedDate: '2026-12-20T10:00:00Z',
    calendarEventId: '',
    originalAppointmentId: '',
    reminder24hSent: false,
    reminder1hSent: false,
    missedAlertSent: false,
    ...overrides,
  };
}

test('generateNextAppointmentId sequences properly', () => {
  assert.equal(generateNextAppointmentId([]), 'APT-0001');
  assert.equal(generateNextAppointmentId(['APT-0001', 'APT-0012']), 'APT-0013');
});

test('buildCalendarEventTitle matches exact required format', () => {
  assert.equal(
    buildCalendarEventTitle('PAT-0001', 'Ahmed', 'Dr. Babur'),
    'PAT-0001 | Ahmed | Dr. Babur'
  );
});

test('isAppointmentMissed honors 30-minute grace period and ignores Completed/Cancelled/Rescheduled', () => {
  const appt = makeAppt({ date: '2026-12-26', time: '17:00', status: 'Upcoming' });
  const at1729 = zonedDateTimeToUtcMs('2026-12-26', '17:29', tz);
  const at1731 = zonedDateTimeToUtcMs('2026-12-26', '17:31', tz);

  assert.equal(isAppointmentMissed(appt, at1729, 30, tz), false);
  assert.equal(isAppointmentMissed(appt, at1731, 30, tz), true);

  // Never mark Completed, Cancelled, or Rescheduled as missed
  assert.equal(isAppointmentMissed(makeAppt({ status: 'Completed' }), at1731, 30, tz), false);
  assert.equal(isAppointmentMissed(makeAppt({ status: 'Cancelled' }), at1731, 30, tz), false);
  assert.equal(isAppointmentMissed(makeAppt({ status: 'Rescheduled' }), at1731, 30, tz), false);
});

test('detectPendingAlerts detects upcoming 15m/1h/24h and missed alerts without duplicates', () => {
  const patientsById = new Map([[patient.patientId, patient]]);
  const settings = {
    timeZone: tz,
    gracePeriodMinutes: 30,
    reminder24hEnabled: true,
    reminder1hEnabled: true,
    reminder15mEnabled: true,
    missedAlertsEnabled: true,
  };

  const appts = [
    makeAppt({ appointmentId: 'APT-0001', date: '2026-12-26', time: '16:00' }), // 17:00 -> missed
    makeAppt({ appointmentId: 'APT-0002', date: '2026-12-26', time: '17:10' }), // 10 min away -> 15m
    makeAppt({ appointmentId: 'APT-0003', date: '2026-12-26', time: '17:45' }), // 45 min away -> 1h
    makeAppt({ appointmentId: 'APT-0004', date: '2026-12-27', time: '10:00' }), // 17h away -> 24h
    makeAppt({ appointmentId: 'APT-0005', date: '2026-12-26', time: '15:00', status: 'Cancelled' }), // ignored
  ];

  const nowMs = zonedDateTimeToUtcMs('2026-12-26', '17:00', tz);
  const firstRun = detectPendingAlerts({
    appointments: appts,
    patientsById,
    existingNotifications: [],
    settings,
    nowMs,
  });

  assert.equal(firstRun.newlyMissedAppointments.length, 1);
  assert.equal(firstRun.newlyMissedAppointments[0].appointmentId, 'APT-0001');
  assert.equal(firstRun.alertsToCreate.length, 4);

  const types = new Map(firstRun.alertsToCreate.map((a) => [a.appointmentId, a.type]));
  assert.equal(types.get('APT-0001'), 'missed');
  assert.equal(types.get('APT-0002'), 'upcoming_15m');
  assert.equal(types.get('APT-0003'), 'upcoming_1h');
  assert.equal(types.get('APT-0004'), 'upcoming_24h');

  // Re-running with existing notifications produces zero duplicates
  const secondRun = detectPendingAlerts({
    appointments: appts,
    patientsById,
    existingNotifications: firstRun.alertsToCreate,
    settings,
    nowMs,
  });
  assert.equal(secondRun.alertsToCreate.length, 0);
});

test('computePatientStats accurately computes Last Visit, Next Appointment, Total, and Missed', () => {
  const nowMs = zonedDateTimeToUtcMs('2026-12-26', '12:00', tz);
  const appts = [
    makeAppt({ appointmentId: 'APT-0001', date: '2026-11-10', time: '10:00', status: 'Completed' }),
    makeAppt({ appointmentId: 'APT-0002', date: '2026-12-10', time: '11:00', status: 'Completed' }),
    makeAppt({ appointmentId: 'APT-0003', date: '2026-12-20', time: '15:00', status: 'Missed' }),
    makeAppt({ appointmentId: 'APT-0004', date: '2026-12-28', time: '16:00', status: 'Upcoming' }),
    makeAppt({ appointmentId: 'APT-0005', date: '2027-01-10', time: '09:00', status: 'Upcoming' }),
    makeAppt({ appointmentId: 'APT-0006', date: '2026-12-15', time: '14:00', status: 'Rescheduled' }),
  ];

  const stats = computePatientStats(appts, 'PAT-0001', nowMs, tz);
  assert.equal(stats.lastVisit?.appointmentId, 'APT-0002');
  assert.equal(stats.nextAppointment?.appointmentId, 'APT-0004');
  assert.equal(stats.totalAppointments, 6);
  assert.equal(stats.missedAppointments, 1);
});
