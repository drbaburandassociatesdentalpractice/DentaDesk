import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {
  Appointment,
  Doctor,
  Patient,
  PatientCategory,
  UserRole,
} from '../types';
import {
  addDaysToDateString,
  formatDateFriendly,
  formatTime12h,
  getLocalDateString,
  getMonthGridDates,
  getWeekDates,
  sortAppointmentsChronologically,
} from '../utils/appointmentLogic';
import { matchesPatientSearch } from '../utils/patientLogic';
import { AppointmentStatusLabel, CategoryLabel } from '../components/StatusLabels';

interface AppointmentsPageProps {
  appointments: Appointment[];
  patients: Patient[];
  doctors: Doctor[];
  timeZone: string;
  userRole: UserRole;
  syncingCalendar: boolean;
  onSyncCalendar: () => void;
  onSchedule: () => void;
  onEdit: (appt: Appointment) => void;
  onReschedule: (appt: Appointment) => void;
  onUpdateStatus: (appt: Appointment, status: Appointment['status']) => void;
  onRequestCancel: (appt: Appointment) => void;
  onViewPatient: (patientId: string) => void;
}

type ViewTab = 'today' | 'tomorrow' | 'upcoming' | 'past' | 'missed' | 'calendar';
type CalendarMode = 'day' | 'week' | 'month';

export const AppointmentsPage: React.FC<AppointmentsPageProps> = ({
  appointments,
  patients,
  doctors,
  timeZone,
  userRole,
  syncingCalendar,
  onSyncCalendar,
  onSchedule,
  onEdit,
  onReschedule,
  onUpdateStatus,
  onRequestCancel,
  onViewPatient,
}) => {
  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const todayStr = getLocalDateString(new Date(), timeZone);
  const tomorrowStr = addDaysToDateString(todayStr, 1);

  const [tab, setTab] = useState<ViewTab>('today');
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('week');
  const [anchorDate, setAnchorDate] = useState(todayStr);

  // Filters
  const [doctorFilter, setDoctorFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | PatientCategory>('All');
  const [patientSearch, setPatientSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.patientId.trim().toUpperCase(), p])),
    [patients]
  );

  const baseFiltered = useMemo(() => {
    return appointments.filter((a) => {
      if (doctorFilter !== 'All' && a.doctorId !== doctorFilter) return false;
      const patient = patientMap.get(a.patientId.trim().toUpperCase());
      if (categoryFilter !== 'All' && patient?.category !== categoryFilter) return false;
      if (dateFilter && a.date !== dateFilter) return false;
      if (patientSearch.trim()) {
        const matchesAppt =
          a.patientName.toLowerCase().includes(patientSearch.trim().toLowerCase()) ||
          a.patientId.toLowerCase().includes(patientSearch.trim().toLowerCase());
        const matchesPatient = patient ? matchesPatientSearch(patient, patientSearch) : false;
        if (!matchesAppt && !matchesPatient) return false;
      }
      return true;
    });
  }, [appointments, doctorFilter, categoryFilter, dateFilter, patientSearch, patientMap]);

  const listAppointments = useMemo(() => {
    if (tab === 'today') {
      return sortAppointmentsChronologically(
        baseFiltered.filter((a) => a.date === todayStr),
        'asc'
      );
    }
    if (tab === 'tomorrow') {
      return sortAppointmentsChronologically(
        baseFiltered.filter((a) => a.date === tomorrowStr),
        'asc'
      );
    }
    if (tab === 'upcoming') {
      return sortAppointmentsChronologically(
        baseFiltered.filter((a) => a.status === 'Upcoming'),
        'asc'
      );
    }
    if (tab === 'missed') {
      return sortAppointmentsChronologically(
        baseFiltered.filter((a) => a.status === 'Missed'),
        'desc'
      );
    }
    // past
    return sortAppointmentsChronologically(
      baseFiltered.filter(
        (a) =>
          a.date < todayStr ||
          a.status === 'Completed' ||
          a.status === 'Cancelled' ||
          a.status === 'Rescheduled'
      ),
      'desc'
    );
  }, [baseFiltered, tab, todayStr, tomorrowStr]);

  const shiftAnchor = (delta: number) => {
    if (calendarMode === 'day') setAnchorDate((d) => addDaysToDateString(d, delta));
    else if (calendarMode === 'week') setAnchorDate((d) => addDaysToDateString(d, delta * 7));
    else {
      const [y, m] = anchorDate.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
      setAnchorDate(dt.toISOString().slice(0, 10));
    }
  };

  const monthDates = useMemo(() => {
    const [y, m] = anchorDate.split('-').map(Number);
    return {
      year: y,
      monthIndex: m - 1,
      cells: getMonthGridDates(y, m - 1),
      label: new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(Date.UTC(y, m - 1, 1))
      ),
    };
  }, [anchorDate]);

  const weekDates = useMemo(() => getWeekDates(anchorDate), [anchorDate]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Appointments</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Synced with Google Calendar · {timeZone}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {canManage && (
            <button
              type="button"
              disabled={syncingCalendar}
              onClick={onSyncCalendar}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${syncingCalendar ? 'animate-spin' : ''}`} />
              Sync Calendar
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={onSchedule}
              className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
            >
              <CalendarPlus className="h-4 w-4" />
              Schedule Appointment
            </button>
          )}
        </div>
      </div>

      {/* View Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit max-w-full overflow-x-auto">
        {(
          [
            ['today', 'Today'],
            ['tomorrow', 'Tomorrow'],
            ['upcoming', 'Upcoming'],
            ['past', 'Past'],
            ['missed', 'Missed'],
            ['calendar', 'Calendar'],
          ] as Array<[ViewTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === key
                ? 'bg-white text-[#173782] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={patientSearch}
            onChange={(e) => setPatientSearch(e.target.value)}
            placeholder="Filter by patient ID, name, or phone..."
            aria-label="Filter appointments by patient"
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900"
          />
        </div>
        <select
          aria-label="Filter by doctor"
          value={doctorFilter}
          onChange={(e) => setDoctorFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          <option value="All">All Doctors</option>
          {doctors.map((d) => (
            <option key={d.doctorId} value={d.doctorId}>
              {d.doctorName} {d.status === 'Inactive' ? '(Inactive)' : ''}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'All' | PatientCategory)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          <option value="All">All Categories</option>
          <option value="Ortho">Ortho</option>
          <option value="General">General</option>
        </select>
        {tab !== 'calendar' && (
          <input
            type="date"
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-800"
          />
        )}
        {dateFilter && tab !== 'calendar' && (
          <button
            type="button"
            onClick={() => setDateFilter('')}
            className="text-xs font-medium text-[#173782] hover:underline"
          >
            Clear date
          </button>
        )}
      </div>

      {/* Calendar View (Day / Week / Month) */}
      {tab === 'calendar' ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => shiftAnchor(-1)}
                aria-label="Previous period"
                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAnchorDate(todayStr)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => shiftAnchor(1)}
                aria-label="Next period"
                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <h2 className="ml-2 text-sm font-semibold text-slate-900">
                {calendarMode === 'month'
                  ? monthDates.label
                  : calendarMode === 'day'
                  ? formatDateFriendly(anchorDate, todayStr)
                  : `${formatDateFriendly(weekDates[0])} – ${formatDateFriendly(weekDates[6])}`}
              </h2>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['day', 'week', 'month'] as CalendarMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCalendarMode(m)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold capitalize ${
                    calendarMode === m ? 'bg-white text-[#173782] shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {calendarMode === 'day' && (
            <div className="divide-y divide-slate-100">
              {sortAppointmentsChronologically(
                baseFiltered.filter((a) => a.date === anchorDate),
                'asc'
              ).length === 0 ? (
                <p className="px-5 py-12 text-center text-sm text-slate-500">
                  No appointments scheduled on {formatDateFriendly(anchorDate, todayStr)}.
                </p>
              ) : (
                sortAppointmentsChronologically(
                  baseFiltered.filter((a) => a.date === anchorDate),
                  'asc'
                ).map((a) => (
                  <div
                    key={a.appointmentId}
                    className={`flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 ${
                      a.status === 'Missed' ? 'bg-red-50/40' : ''
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-20 shrink-0 font-mono text-sm font-semibold tabular-nums text-[#173782]">
                        {formatTime12h(a.time)}
                      </div>
                      <div>
                        <button
                          type="button"
                          onClick={() => onViewPatient(a.patientId)}
                          className="font-semibold text-slate-900 hover:text-[#173782] hover:underline"
                        >
                          {a.patientName}
                        </button>
                        <p className="text-xs text-slate-500">
                          {a.patientId} · {a.doctorName} · {a.durationMinutes} min
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <AppointmentStatusLabel status={a.status} />
                      {canManage && a.status === 'Upcoming' && (
                        <button
                          type="button"
                          onClick={() => onReschedule(a)}
                          className="text-xs font-medium text-[#173782] hover:underline"
                        >
                          Reschedule
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {calendarMode === 'week' && (
            <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-7 md:divide-x md:divide-y-0">
              {weekDates.map((dStr) => {
                const dayAppts = sortAppointmentsChronologically(
                  baseFiltered.filter((a) => a.date === dStr && a.status !== 'Rescheduled'),
                  'asc'
                );
                const isToday = dStr === todayStr;
                const label = new Intl.DateTimeFormat('en-US', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  timeZone: 'UTC',
                }).format(new Date(`${dStr}T00:00:00Z`));
                return (
                  <div key={dStr} className="min-h-[180px] p-2.5">
                    <div
                      className={`mb-2 text-xs font-semibold tabular-nums ${
                        isToday ? 'text-[#173782]' : 'text-slate-600'
                      }`}
                    >
                      {label}
                      {isToday && ' (Today)'}
                    </div>
                    <div className="space-y-1.5">
                      {dayAppts.length === 0 ? (
                        <p className="text-[11px] text-slate-400">Open</p>
                      ) : (
                        dayAppts.map((a) => (
                          <button
                            key={a.appointmentId}
                            type="button"
                            onClick={() => onViewPatient(a.patientId)}
                            className={`w-full rounded-md border px-2 py-1.5 text-left text-xs transition-colors ${
                              a.status === 'Missed'
                                ? 'border-red-200 bg-red-50 text-red-900'
                                : a.status === 'Completed'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                : 'border-slate-200 bg-slate-50 text-slate-900 hover:border-[#173782]'
                            }`}
                          >
                            <div className="font-mono text-[11px] font-semibold tabular-nums">
                              {formatTime12h(a.time)}
                            </div>
                            <div className="truncate font-medium">{a.patientName}</div>
                            <div className="truncate text-[11px] opacity-75">{a.doctorName}</div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {calendarMode === 'month' && (
            <div>
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-600">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                  <div key={day} className="py-2">
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
                {monthDates.cells.map((dStr) => {
                  const inMonth = Number(dStr.slice(5, 7)) - 1 === monthDates.monthIndex;
                  const dayNum = Number(dStr.slice(8, 10));
                  const dayAppts = baseFiltered.filter(
                    (a) => a.date === dStr && a.status !== 'Rescheduled'
                  );
                  const isToday = dStr === todayStr;
                  return (
                    <button
                      key={dStr}
                      type="button"
                      onClick={() => {
                        setAnchorDate(dStr);
                        setCalendarMode('day');
                      }}
                      className={`min-h-[88px] p-2 text-left transition-colors hover:bg-slate-50 ${
                        inMonth ? 'bg-white' : 'bg-slate-50/60 text-slate-400'
                      }`}
                    >
                      <div
                        className={`text-xs font-semibold tabular-nums ${
                          isToday ? 'text-[#173782]' : ''
                        }`}
                      >
                        {dayNum}
                      </div>
                      <div className="mt-1 space-y-1">
                        {dayAppts.slice(0, 2).map((a) => (
                          <div
                            key={a.appointmentId}
                            className={`truncate rounded px-1 py-0.5 text-[10px] font-medium ${
                              a.status === 'Missed'
                                ? 'bg-red-50 text-red-700'
                                : a.status === 'Completed'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-[#eef2fa] text-[#173782]'
                            }`}
                          >
                            {a.time} {a.patientName}
                          </div>
                        ))}
                        {dayAppts.length > 2 && (
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            +{dayAppts.length - 2} more
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Table View */
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {listAppointments.length === 0 ? (
            <div className="px-6 py-14 text-center text-sm text-slate-500">
              No appointments found in this view.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Date &amp; Time</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Phone</th>
                    <th className="px-4 py-3">Doctor</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listAppointments.map((a) => {
                    const patient = patientMap.get(a.patientId.trim().toUpperCase());
                    return (
                      <tr
                        key={a.appointmentId}
                        className={`hover:bg-slate-50/70 ${
                          a.status === 'Missed' ? 'bg-red-50/35' : ''
                        }`}
                      >
                        <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">
                            {formatDateFriendly(a.date, todayStr)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {formatTime12h(a.time)} · {a.durationMinutes} min
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewPatient(a.patientId)}
                            className="font-medium text-slate-900 hover:text-[#173782] hover:underline"
                          >
                            {a.patientName}
                          </button>
                          <div className="text-xs font-mono text-slate-500">{a.patientId}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {patient ? <CategoryLabel category={patient.category} /> : '—'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                          {patient?.phone1 || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{a.doctorName}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <AppointmentStatusLabel status={a.status} />
                          {a.originalAppointmentId && (
                            <div className="text-[11px] font-mono text-slate-400">
                              from {a.originalAppointmentId}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2.5 text-xs font-medium">
                            {(a.status === 'Upcoming' || a.status === 'Missed') && (
                              <button
                                type="button"
                                onClick={() => onUpdateStatus(a, 'Completed')}
                                className="text-emerald-700 hover:underline"
                              >
                                Complete
                              </button>
                            )}
                            {canManage && a.status === 'Upcoming' && (
                              <button
                                type="button"
                                onClick={() => onEdit(a)}
                                className="text-slate-700 hover:underline"
                              >
                                Edit
                              </button>
                            )}
                            {canManage && (a.status === 'Upcoming' || a.status === 'Missed') && (
                              <button
                                type="button"
                                onClick={() => onReschedule(a)}
                                className="text-[#173782] hover:underline"
                              >
                                Reschedule
                              </button>
                            )}
                            {canManage && a.status === 'Upcoming' && (
                              <button
                                type="button"
                                onClick={() => onUpdateStatus(a, 'Missed')}
                                className="text-amber-700 hover:underline"
                              >
                                Missed
                              </button>
                            )}
                            {canManage && a.status === 'Upcoming' && (
                              <button
                                type="button"
                                onClick={() => onRequestCancel(a)}
                                className="text-red-600 hover:underline"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
