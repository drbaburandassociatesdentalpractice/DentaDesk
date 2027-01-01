import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarEventTitle,
  computePatientStats,
  detectPendingAlerts,
  formatDaysAgo,
  generateNextAppointmentId,
  getDaysSinceLastVisit,
  isAppointmentMissed,
  matchesVisitInactivityFilter,
  zonedDateTimeToUtcMs,
} from './appointmentLogic';
import { getCategoryColor, getDoctorColor } from './colorUtils';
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

test('visit inactivity filter supports never, day, week, month, quarter, and year', () => {
  const appts = [
    makeAppt({ appointmentId: 'APT-1', patientId: 'PAT-A', date: '2026-12-25', status: 'Completed' }), // 1 day ago
    makeAppt({ appointmentId: 'APT-2', patientId: 'PAT-B', date: '2026-12-19', status: 'Completed' }), // 7 days ago
    makeAppt({ appointmentId: 'APT-3', patientId: 'PAT-C', date: '2026-11-26', status: 'Completed' }), // 30 days ago
    makeAppt({ appointmentId: 'APT-4', patientId: 'PAT-D', date: '2026-09-27', status: 'Completed' }), // 90 days ago
    makeAppt({ appointmentId: 'APT-5', patientId: 'PAT-E', date: '2025-12-26', status: 'Completed' }), // 365 days ago
    makeAppt({ appointmentId: 'APT-6', patientId: 'PAT-F', date: '2026-12-20', status: 'Missed' }), // never completed
  ];
  const today = '2026-12-26';

  assert.equal(getDaysSinceLastVisit(appts, 'PAT-A', today), 1);
  assert.equal(getDaysSinceLastVisit(appts, 'PAT-B', today), 7);
  assert.equal(getDaysSinceLastVisit(appts, 'PAT-C', today), 30);
  assert.equal(getDaysSinceLastVisit(appts, 'PAT-D', today), 90);
  assert.equal(getDaysSinceLastVisit(appts, 'PAT-E', today), 365);
  assert.equal(getDaysSinceLastVisit(appts, 'PAT-F', today), null);

  assert.equal(matchesVisitInactivityFilter(null, 'never'), true);
  assert.equal(matchesVisitInactivityFilter(1, 'never'), false);
  assert.equal(matchesVisitInactivityFilter(1, 'day'), true);
  assert.equal(matchesVisitInactivityFilter(1, 'week'), false);
  assert.equal(matchesVisitInactivityFilter(7, 'week'), true);
  assert.equal(matchesVisitInactivityFilter(29, 'month'), false);
  assert.equal(matchesVisitInactivityFilter(30, 'month'), true);
  assert.equal(matchesVisitInactivityFilter(null, 'month'), true);
  assert.equal(matchesVisitInactivityFilter(89, 'quarter'), false);
  assert.equal(matchesVisitInactivityFilter(90, 'quarter'), true);
  assert.equal(matchesVisitInactivityFilter(364, 'year'), false);
  assert.equal(matchesVisitInactivityFilter(365, 'year'), true);

  assert.equal(formatDaysAgo(null), 'Never visited');
  assert.equal(formatDaysAgo(0), 'Today');
  assert.equal(formatDaysAgo(1), '1 day ago');
  assert.equal(formatDaysAgo(45), '1 month ago');
  assert.equal(formatDaysAgo(740), '2 years ago');
});

test('doctor and category color helpers assign distinct colors consistently', () => {
  const doctors = [
    { doctorId: 'DOC-001', doctorName: 'Dr. Babur', status: 'Active' as const, addedDate: '2026-01-01' },
    { doctorId: 'DOC-002', doctorName: 'Dr. Sana', status: 'Active' as const, addedDate: '2026-01-02' },
  ];
  assert.notEqual(getDoctorColor('DOC-001', doctors).hex, getDoctorColor('DOC-002', doctors).hex);
  assert.equal(getDoctorColor('DOC-001', doctors).hex, getDoctorColor('Dr. Babur', doctors).hex);
  assert.notEqual(getCategoryColor('Ortho').hex, getCategoryColor('General').hex);
});

test('detectPendingAlerts honors disabled toggles and custom gracePeriodMinutes', () => {
  const patientsById = new Map([[patient.patientId, patient]]);
  const nowMs = zonedDateTimeToUtcMs('2026-12-26', '17:20', tz);
  const appts = [
    makeAppt({ appointmentId: 'APT-0010', date: '2026-12-26', time: '17:00' }), // 20m past
    makeAppt({ appointmentId: 'APT-0011', date: '2026-12-26', time: '17:30' }), // 10m away
  ];

  // With 15m grace period and 15m reminders disabled, APT-0010 is missed and APT-0011 should not fire 15m
  const res = detectPendingAlerts({
    appointments: appts,
    patientsById,
    existingNotifications: [],
    settings: {
      timeZone: tz,
      gracePeriodMinutes: 15,
      reminder24hEnabled: false,
      reminder1hEnabled: false,
      reminder15mEnabled: false,
      missedAlertsEnabled: true,
    },
    nowMs,
  });

  assert.equal(res.newlyMissedAppointments.length, 1);
  assert.equal(res.newlyMissedAppointments[0].appointmentId, 'APT-0010');
  assert.equal(res.alertsToCreate.length, 1);
  assert.equal(res.alertsToCreate[0].type, 'missed');
});
