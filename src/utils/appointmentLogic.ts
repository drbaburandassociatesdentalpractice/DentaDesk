import type {
  Appointment,
  AppSettings,
  NotificationRecord,
  NotificationType,
  Patient,
  PatientStats,
} from '../types';

export function formatAppointmentId(num: number): string {
  return `APT-${String(num).padStart(4, '0')}`;
}

export function generateNextAppointmentId(existingIds: Iterable<string>): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const match = trimmed.match(/^APT-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10) || 0;
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(formatAppointmentId(candidate).toUpperCase())) {
    candidate += 1;
  }
  return formatAppointmentId(candidate);
}

export function generateNextDoctorId(existingIds: Iterable<string>): string {
  let maxNum = 0;
  const used = new Set<string>();
  for (const id of existingIds) {
    const trimmed = id.trim();
    if (!trimmed) continue;
    used.add(trimmed.toUpperCase());
    const match = trimmed.match(/^DOC-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10) || 0;
      if (n > maxNum) maxNum = n;
    }
  }
  let candidate = maxNum + 1;
  while (used.has(`DOC-${String(candidate).padStart(3, '0')}`)) {
    candidate += 1;
  }
  return `DOC-${String(candidate).padStart(3, '0')}`;
}

/**
 * Returns local date string YYYY-MM-DD in the given IANA timezone.
 */
export function getLocalDateString(date: Date, timeZone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || undefined,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes the UTC epoch millisecond timestamp corresponding to a wall-clock
 * YYYY-MM-DD + HH:mm in a specified IANA timezone.
 */
export function zonedDateTimeToUtcMs(dateStr: string, timeStr: string, timeZone?: string): number {
  const [y, m, d] = (dateStr || '1970-01-01').split('-').map(Number);
  const [hh, mm] = (timeStr || '00:00').split(':').map(Number);
  if (!timeZone) {
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
  }
  try {
    const utcGuess = Date.UTC(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(utcGuess));
    const py = Number(parts.find((p) => p.type === 'year')?.value);
    const pm = Number(parts.find((p) => p.type === 'month')?.value);
    const pd = Number(parts.find((p) => p.type === 'day')?.value);
    let ph = Number(parts.find((p) => p.type === 'hour')?.value);
    if (ph === 24) ph = 0;
    const pmin = Number(parts.find((p) => p.type === 'minute')?.value);
    const ps = Number(parts.find((p) => p.type === 'second')?.value);
    const zonedAsUtc = Date.UTC(py, pm - 1, pd, ph, pmin, ps, 0);
    const offsetMs = zonedAsUtc - utcGuess;
    return utcGuess - offsetMs;
  } catch {
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
  }
}

export function formatTime12h(time24: string): string {
  if (!time24 || !time24.includes(':')) return time24 || '';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  if (Number.isNaN(h)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${(mStr || '00').padStart(2, '0')} ${suffix}`;
}

export function formatDateFriendly(dateStr: string, todayStr?: string): string {
  if (!dateStr) return '—';
  if (todayStr) {
    if (dateStr === todayStr) return 'Today';
    if (dateStr === addDaysToDateString(todayStr, 1)) return 'Tomorrow';
    if (dateStr === addDaysToDateString(todayStr, -1)) return 'Yesterday';
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

/**
 * Exact event title required by specification:
 * PAT-0001 | Ahmed | Dr. Babur
 */
export function buildCalendarEventTitle(patientId: string, patientName: string, doctorName: string): string {
  return `${patientId} | ${patientName} | ${doctorName}`;
}

export function buildCalendarEventDescription(params: {
  appointment: Appointment;
  patient?: Patient;
}): string {
  const { appointment, patient } = params;
  const phones = patient
    ? [patient.phone1, patient.phone2, patient.phone3, patient.additionalPhones].filter(Boolean).join(', ')
    : '';
  const lines = [
    `Appointment ID: ${appointment.appointmentId}`,
    `Patient ID: ${appointment.patientId}`,
    `Patient Name: ${appointment.patientName}`,
    `Category: ${patient?.category ?? 'Unknown'}`,
    `Phone Numbers: ${phones || 'Not provided'}`,
    `Doctor: ${appointment.doctorName}`,
    `Status: ${appointment.status}`,
  ];
  if (appointment.originalAppointmentId) {
    lines.push(`Rescheduled From: ${appointment.originalAppointmentId}`);
  }
  if (appointment.notes) {
    lines.push(`Notes: ${appointment.notes}`);
  }
  return lines.join('\n');
}

export function isAppointmentMissed(
  appt: Appointment,
  nowMs: number,
  gracePeriodMinutes: number,
  timeZone?: string
): boolean {
  // Never automatically mark Completed, Cancelled, Rescheduled, or already Missed
  if (appt.status !== 'Upcoming') return false;
  const startMs = zonedDateTimeToUtcMs(appt.date, appt.time, timeZone);
  const cutoffMs = startMs + gracePeriodMinutes * 60 * 1000;
  return nowMs > cutoffMs;
}

export interface DetectedAlert {
  type: NotificationType;
  appointment: Appointment;
  message: string;
}

/**
 * Scans appointments to detect:
 * 1. Newly missed appointments (strictly Upcoming past scheduled time + grace period)
 * 2. Upcoming appointments entering the 24h, 1h, or 15m reminder windows
 * Deduplicates strictly against existing notification records so alerts never repeat!
 */
export function detectPendingAlerts(params: {
  appointments: Appointment[];
  patientsById: Map<string, Patient>;
  existingNotifications: NotificationRecord[];
  settings: Pick<
    AppSettings,
    | 'timeZone'
    | 'gracePeriodMinutes'
    | 'reminder24hEnabled'
    | 'reminder1hEnabled'
    | 'reminder15mEnabled'
    | 'missedAlertsEnabled'
  >;
  nowMs: number;
}): {
  newlyMissedAppointments: Appointment[];
  alertsToCreate: NotificationRecord[];
} {
  const { appointments, existingNotifications, patientsById, settings, nowMs } = params;
  const existingKeys = new Set<string>(
    existingNotifications.map((n) => `${n.appointmentId}::${n.type}`)
  );

  const newlyMissedAppointments: Appointment[] = [];
  const alertsToCreate: NotificationRecord[] = [];
  const nowIso = new Date(nowMs).toISOString();

  for (const appt of appointments) {
    if (appt.status !== 'Upcoming') continue;

    const patient = patientsById.get(appt.patientId.toUpperCase());
    const startMs = zonedDateTimeToUtcMs(appt.date, appt.time, settings.timeZone);
    const diffMinutes = (startMs - nowMs) / 60000;

    // 1. Check missed appointment
    if (isAppointmentMissed(appt, nowMs, settings.gracePeriodMinutes, settings.timeZone)) {
      newlyMissedAppointments.push(appt);
      const key = `${appt.appointmentId}::missed`;
      if (settings.missedAlertsEnabled && !appt.missedAlertSent && !existingKeys.has(key)) {
        existingKeys.add(key);
        alertsToCreate.push({
          notificationId: `NTF-${appt.appointmentId}-MISSED`,
          type: 'missed',
          appointmentId: appt.appointmentId,
          patientId: appt.patientId,
          patientName: appt.patientName,
          category: patient?.category ?? 'General',
          phone: patient?.phone1 ?? '',
          doctorName: appt.doctorName,
          scheduledDate: appt.date,
          scheduledTime: appt.time,
          message: `Missed appointment with ${appt.doctorName} scheduled for ${formatDateFriendly(appt.date)} at ${formatTime12h(appt.time)}.`,
          createdAt: nowIso,
          read: false,
          dismissed: false,
          channel: 'In-App',
        });
      }
      continue;
    }

    // 2. Check upcoming reminder windows (mutually exclusive: pick most urgent active window)
    let matchedType: NotificationType | null = null;
    let label = '';

    if (settings.reminder15mEnabled && diffMinutes >= 0 && diffMinutes <= 15) {
      matchedType = 'upcoming_15m';
      label = 'in 15 minutes';
    } else if (settings.reminder1hEnabled && diffMinutes > 15 && diffMinutes <= 60) {
      matchedType = 'upcoming_1h';
      label = 'in 1 hour';
    } else if (
      settings.reminder24hEnabled &&
      diffMinutes > 60 &&
      diffMinutes <= 24 * 60
    ) {
      matchedType = 'upcoming_24h';
      label = 'within 24 hours';
    }

    if (matchedType) {
      if (matchedType === 'upcoming_24h' && appt.reminder24hSent) continue;
      if (matchedType === 'upcoming_1h' && appt.reminder1hSent) continue;
      const key = `${appt.appointmentId}::${matchedType}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        alertsToCreate.push({
          notificationId: `NTF-${appt.appointmentId}-${matchedType.toUpperCase()}`,
          type: matchedType,
          appointmentId: appt.appointmentId,
          patientId: appt.patientId,
          patientName: appt.patientName,
          category: patient?.category ?? 'General',
          phone: patient?.phone1 ?? '',
          doctorName: appt.doctorName,
          scheduledDate: appt.date,
          scheduledTime: appt.time,
          message: `Upcoming appointment ${label} with ${appt.doctorName} at ${formatTime12h(appt.time)}.`,
          createdAt: nowIso,
          read: false,
          dismissed: false,
          channel: 'In-App',
        });
      }
    }
  }

  return { newlyMissedAppointments, alertsToCreate };
}

/**
 * Computes patient profile summary statistics:
 * - Last Visit: latest Completed appointment
 * - Next Appointment: nearest valid Upcoming appointment
 * - Total Appointments: all records preserved in history
 * - Missed Appointments: count of Missed status records
 */
export function computePatientStats(
  appointments: Appointment[],
  patientId: string,
  nowMs: number,
  timeZone?: string
): PatientStats {
  const target = patientId.trim().toUpperCase();
  const patientAppts = appointments.filter((a) => a.patientId.trim().toUpperCase() === target);

  const completed = patientAppts
    .filter((a) => a.status === 'Completed')
    .sort((a, b) => {
      const ta = zonedDateTimeToUtcMs(a.date, a.time, timeZone);
      const tb = zonedDateTimeToUtcMs(b.date, b.time, timeZone);
      return tb - ta;
    });

  const upcoming = patientAppts
    .filter((a) => a.status === 'Upcoming')
    .filter((a) => {
      const endMs = zonedDateTimeToUtcMs(a.date, a.time, timeZone) + a.durationMinutes * 60000;
      return endMs >= nowMs - 60 * 60 * 1000; // still current/upcoming
    })
    .sort((a, b) => {
      const ta = zonedDateTimeToUtcMs(a.date, a.time, timeZone);
      const tb = zonedDateTimeToUtcMs(b.date, b.time, timeZone);
      return ta - tb;
    });

  const missedCount = patientAppts.filter((a) => a.status === 'Missed').length;

  return {
    lastVisit: completed[0] ?? null,
    nextAppointment: upcoming[0] ?? null,
    totalAppointments: patientAppts.length,
    missedAppointments: missedCount,
  };
}

export function sortAppointmentsChronologically(
  appointments: Appointment[],
  direction: 'asc' | 'desc' = 'asc'
): Appointment[] {
  return [...appointments].sort((a, b) => {
    const ka = `${a.date} ${a.time}`;
    const kb = `${b.date} ${b.time}`;
    return direction === 'asc' ? ka.localeCompare(kb) : kb.localeCompare(ka);
  });
}

export function getMonthGridDates(year: number, monthIndex0: number): string[] {
  const first = new Date(Date.UTC(year, monthIndex0, 1));
  const startDayOfWeek = first.getUTCDay(); // 0 = Sun
  const start = new Date(Date.UTC(year, monthIndex0, 1 - startDayOfWeek));
  const cells: string[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(start.getTime() + i * 86400000);
    cells.push(dt.toISOString().slice(0, 10));
  }
  return cells;
}

export function getWeekDates(anchorDateStr: string): string[] {
  const [y, m, d] = anchorDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const start = new Date(dt.getTime() - dow * 86400000);
  return Array.from({ length: 7 }, (_, i) =>
    new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10)
  );
}

export const VISIT_INACTIVITY_THRESHOLDS: Record<
  Exclude<import('../types').VisitInactivityFilter, 'all' | 'never'>,
  number
> = {
  day: 1,
  week: 7,
  month: 30,
  quarter: 90,
  year: 365,
};

/**
 * Computes how many calendar days have passed since a patient's most recent
 * Completed appointment (relative to todayStr in YYYY-MM-DD format).
 * Returns null if the patient has never completed a visit.
 */
export function getDaysSinceLastVisit(
  appointments: Appointment[],
  patientId: string,
  todayStr: string
): number | null {
  const target = patientId.trim().toUpperCase();
  let latestDate = '';
  for (const a of appointments) {
    if (a.status !== 'Completed') continue;
    if (a.patientId.trim().toUpperCase() !== target) continue;
    if (a.date && a.date > latestDate) {
      latestDate = a.date;
    }
  }
  if (!latestDate) return null;
  const [ly, lm, ld] = latestDate.split('-').map(Number);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const lastMs = Date.UTC(ly, (lm || 1) - 1, ld || 1);
  const todayMs = Date.UTC(ty, (tm || 1) - 1, td || 1);
  return Math.max(0, Math.floor((todayMs - lastMs) / 86400000));
}

export function getLastCompletedVisitDate(
  appointments: Appointment[],
  patientId: string
): string | null {
  const target = patientId.trim().toUpperCase();
  let latestDate = '';
  for (const a of appointments) {
    if (a.status !== 'Completed') continue;
    if (a.patientId.trim().toUpperCase() !== target) continue;
    if (a.date && a.date > latestDate) latestDate = a.date;
  }
  return latestDate || null;
}

/**
 * Matches a patient against the "last visited more than..." follow-up filter.
 * Note: For day/week/month/quarter/year, patients who have NEVER visited
 * are also included because they require follow-up too. Use 'never' to
 * strictly isolate patients with zero completed visits.
 */
export function matchesVisitInactivityFilter(
  daysSinceLastVisit: number | null,
  filter: import('../types').VisitInactivityFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'never') return daysSinceLastVisit === null;
  const minDays = VISIT_INACTIVITY_THRESHOLDS[filter];
  if (daysSinceLastVisit === null) return true;
  return daysSinceLastVisit >= minDays;
}

export function formatDaysAgo(days: number | null): string {
  if (days === null) return 'Never visited';
  if (days === 0) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (days < 365) {
    return months === 1 ? '1 month ago' : `${months} months ago`;
  }
  const years = Math.floor(days / 365);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

export function formatDateTimeLive(isoString: string, timeZone?: string): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString;
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || undefined,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return dt.toLocaleString();
  }
}
