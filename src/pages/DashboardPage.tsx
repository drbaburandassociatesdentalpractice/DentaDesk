import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  Check,
  Clock,
  Eye,
  Share2,
  Trash2,
  Upload,
  UserPlus,
  UserX,
} from 'lucide-react';
import type {
  Appointment,
  Doctor,
  NotificationRecord,
  Patient,
  PatientCategory,
  PatientStatus,
  UserRole,
  VisitInactivityFilter,
} from '../types';
import {
  addDaysToDateString,
  formatDateFriendly,
  formatTime12h,
  getDaysSinceLastVisit,
  getLocalDateString,
  matchesVisitInactivityFilter,
  sortAppointmentsChronologically,
} from '../utils/appointmentLogic';
import { getCategoryColor, getDoctorColor } from '../utils/colorUtils';
import { AppointmentStatusLabel, CategoryLabel, DoctorLabel } from '../components/StatusLabels';
import { RowActionsMenu, type RowActionItem } from '../components/RowActionsMenu';

export type AppointmentsQuickTab = 'today' | 'tomorrow' | 'upcoming' | 'past' | 'missed' | 'calendar';

interface DashboardPageProps {
  patients: Patient[];
  appointments: Appointment[];
  doctors: Doctor[];
  notifications: NotificationRecord[];
  timeZone: string;
  userRole: UserRole;
  onAddPatient: () => void;
  onImportPatients: () => void;
  onScheduleAppointment: () => void;
  onViewPatient: (patientId: string) => void;
  onUpdateAppointmentStatus: (appt: Appointment, status: Appointment['status']) => void;
  onRescheduleAppointment: (appt: Appointment) => void;
  onDeleteAppointment?: (appt: Appointment) => void;
  onOpenNotifications: () => void;
  onShareToday: () => void;
  onOpenPatientsFilter: (opts: {
    category?: 'All' | PatientCategory;
    status?: 'All' | PatientStatus;
    inactivity?: VisitInactivityFilter;
  }) => void;
  onOpenAppointmentsTab: (tab: AppointmentsQuickTab) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  patients,
  appointments,
  doctors,
  notifications,
  timeZone,
  userRole,
  onAddPatient,
  onImportPatients,
  onScheduleAppointment,
  onViewPatient,
  onUpdateAppointmentStatus,
  onRescheduleAppointment,
  onDeleteAppointment,
  onOpenNotifications,
  onShareToday,
  onOpenPatientsFilter,
  onOpenAppointmentsTab,
}) => {
  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const todayStr = getLocalDateString(new Date(), timeZone);
  const tomorrowStr = addDaysToDateString(todayStr, 1);

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [p.patientId.trim().toUpperCase(), p])),
    [patients]
  );

  const stats = useMemo(() => {
    const active = patients.filter((p) => p.status === 'Active').length;
    const inactive = patients.length - active;
    const ortho = patients.filter((p) => p.category === 'Ortho').length;
    const general = patients.filter((p) => p.category === 'General').length;
    const aligner = patients.filter((p) => p.category === 'Aligner').length;
    const todayAppts = appointments.filter((a) => a.date === todayStr && a.status !== 'Rescheduled').length;
    const upcomingAppts = appointments.filter((a) => a.status === 'Upcoming').length;
    const missedAppts = appointments.filter((a) => a.status === 'Missed').length;
    const overdueMonth = patients.filter((p) => {
      if (p.status !== 'Active') return false;
      const days = getDaysSinceLastVisit(appointments, p.patientId, todayStr);
      return matchesVisitInactivityFilter(days, 'month');
    }).length;
    const neverVisited = patients.filter((p) => {
      const days = getDaysSinceLastVisit(appointments, p.patientId, todayStr);
      return days === null;
    }).length;
    return {
      totalPatients: patients.length,
      active,
      inactive,
      ortho,
      general,
      aligner,
      todayAppts,
      upcomingAppts,
      missedAppts,
      overdueMonth,
      neverVisited,
    };
  }, [patients, appointments, todayStr]);

  const todayList = useMemo(
    () =>
      sortAppointmentsChronologically(
        appointments.filter((a) => a.date === todayStr && a.status !== 'Rescheduled'),
        'asc'
      ),
    [appointments, todayStr]
  );

  const upcomingList = useMemo(
    () =>
      sortAppointmentsChronologically(
        appointments.filter((a) => a.status === 'Upcoming' && a.date >= tomorrowStr),
        'asc'
      ).slice(0, 8),
    [appointments, tomorrowStr]
  );

  const missedList = useMemo(
    () =>
      sortAppointmentsChronologically(
        appointments.filter((a) => a.status === 'Missed'),
        'desc'
      ).slice(0, 8),
    [appointments]
  );

  const recentNotifications = useMemo(
    () => [...notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6),
    [notifications]
  );

  const renderRow = (appt: Appointment, highlightMissed = false) => {
    const patient = patientMap.get(appt.patientId.trim().toUpperCase());
    const docTheme = getDoctorColor(appt.doctorId || appt.doctorName, doctors);
    return (
      <tr
        key={appt.appointmentId}
        className={`hover:bg-slate-50/80 ${highlightMissed ? 'bg-red-50/35' : ''}`}
      >
        <td
          className="px-4 py-3 whitespace-nowrap border-l-4"
          style={{ borderLeftColor: highlightMissed ? '#dc2626' : docTheme.hex }}
        >
          <button
            type="button"
            onClick={() => onViewPatient(appt.patientId)}
            className="text-left font-medium text-slate-900 hover:text-[#173782] hover:underline"
          >
            {appt.patientName}
          </button>
          <div className="text-xs text-slate-500 font-mono tabular-nums">
            {appt.patientId}
            {patient && (
              <>
                <span aria-hidden="true"> · </span>
                <CategoryLabel category={patient.category} />
              </>
            )}
          </div>
          {appt.notes && (
            <p className="mt-0.5 max-w-[260px] truncate text-xs text-slate-500">
              Note: {appt.notes}
            </p>
          )}
        </td>
        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
          {patient?.phone1 || '—'}
        </td>
        <td className="px-4 py-3 text-sm whitespace-nowrap">
          <DoctorLabel doctorId={appt.doctorId} doctorName={appt.doctorName} doctors={doctors} />
        </td>
        <td className="px-4 py-3 text-sm text-slate-800 tabular-nums whitespace-nowrap">
          <div>{formatDateFriendly(appt.date, todayStr)}</div>
          <div className="text-xs text-slate-500">{formatTime12h(appt.time)}</div>
        </td>
        <td className="px-4 py-3 whitespace-nowrap">
          <AppointmentStatusLabel status={appt.status} />
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          {(() => {
            const menuItems: RowActionItem[] = [
              {
                label: 'View Patient',
                icon: <Eye className="h-3.5 w-3.5" />,
                onClick: () => onViewPatient(appt.patientId),
              },
            ];
            if (canManage && (appt.status === 'Upcoming' || appt.status === 'Missed')) {
              menuItems.push({
                label: 'Reschedule',
                icon: <CalendarClock className="h-3.5 w-3.5" />,
                onClick: () => onRescheduleAppointment(appt),
              });
            }
            if (appt.status === 'Missed') {
              menuItems.push({
                label: 'Mark Completed',
                icon: <Check className="h-3.5 w-3.5" />,
                onClick: () => onUpdateAppointmentStatus(appt, 'Completed'),
              });
            }
            if (canManage && onDeleteAppointment) {
              menuItems.push({
                label: 'Move to Trash',
                icon: <Trash2 className="h-3.5 w-3.5" />,
                danger: true,
                dividerAbove: true,
                onClick: () => onDeleteAppointment(appt),
              });
            }
            return (
              <RowActionsMenu
                ariaLabel={`Actions for ${appt.patientName}`}
                primaryAction={
                  appt.status === 'Upcoming'
                    ? {
                        label: 'Complete',
                        onClick: () => onUpdateAppointmentStatus(appt, 'Completed'),
                      }
                    : undefined
                }
                items={menuItems}
              />
            );
          })()}
        </td>
      </tr>
    );
  };

  const orthoTheme = getCategoryColor('Ortho');
  const generalTheme = getCategoryColor('General');
  const alignerTheme = getCategoryColor('Aligner');

  const statCards: Array<{
    label: string;
    value: number;
    color: string;
    accentHex: string;
    onClick: () => void;
    hint: string;
  }> = [
    {
      label: 'Total Patients',
      value: stats.totalPatients,
      color: 'text-slate-900',
      accentHex: '#173782',
      hint: 'View all patients',
      onClick: () => onOpenPatientsFilter({ category: 'All', status: 'All', inactivity: 'all' }),
    },
    {
      label: 'Active',
      value: stats.active,
      color: 'text-emerald-700',
      accentHex: '#059669',
      hint: 'Filter active patients',
      onClick: () => onOpenPatientsFilter({ category: 'All', status: 'Active', inactivity: 'all' }),
    },
    {
      label: 'Inactive',
      value: stats.inactive,
      color: 'text-slate-500',
      accentHex: '#64748b',
      hint: 'Filter inactive patients',
      onClick: () => onOpenPatientsFilter({ category: 'All', status: 'Inactive', inactivity: 'all' }),
    },
    {
      label: 'Ortho',
      value: stats.ortho,
      color: orthoTheme.textClass,
      accentHex: orthoTheme.hex,
      hint: 'Filter Ortho patients',
      onClick: () => onOpenPatientsFilter({ category: 'Ortho', status: 'All', inactivity: 'all' }),
    },
    {
      label: 'General',
      value: stats.general,
      color: generalTheme.textClass,
      accentHex: generalTheme.hex,
      hint: 'Filter General patients',
      onClick: () => onOpenPatientsFilter({ category: 'General', status: 'All', inactivity: 'all' }),
    },
    {
      label: 'Aligner',
      value: stats.aligner,
      color: alignerTheme.textClass,
      accentHex: alignerTheme.hex,
      hint: 'Filter Aligner patients',
      onClick: () => onOpenPatientsFilter({ category: 'Aligner', status: 'All', inactivity: 'all' }),
    },
    {
      label: 'Today',
      value: stats.todayAppts,
      color: 'text-[#173782]',
      accentHex: '#2563eb',
      hint: 'View today’s appointments',
      onClick: () => onOpenAppointmentsTab('today'),
    },
    {
      label: 'Upcoming',
      value: stats.upcomingAppts,
      color: 'text-amber-700',
      accentHex: '#d97706',
      hint: 'View upcoming appointments',
      onClick: () => onOpenAppointmentsTab('upcoming'),
    },
    {
      label: 'Missed',
      value: stats.missedAppts,
      color: stats.missedAppts > 0 ? 'text-red-600' : 'text-slate-900',
      accentHex: stats.missedAppts > 0 ? '#dc2626' : '#94a3b8',
      hint: 'View missed appointments',
      onClick: () => onOpenAppointmentsTab('missed'),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Overview for {formatDateFriendly(todayStr)} · {timeZone}
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onImportPatients}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Upload className="h-4 w-4 text-[#173782]" />
              Import Patients
            </button>
            <button
              type="button"
              onClick={onAddPatient}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4 text-[#173782]" />
              Add Patient
            </button>
            <button
              type="button"
              onClick={onScheduleAppointment}
              className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68] whitespace-nowrap"
            >
              <CalendarPlus className="h-4 w-4" />
              Schedule Appointment
            </button>
          </div>
        )}
      </div>

      {/* Clickable Statistics strip with color accent bars */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9">
        {statCards.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            title={item.hint}
            className="group relative min-w-0 bg-white px-3.5 py-3.5 text-left transition-colors hover:bg-slate-50 focus:z-10 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#173782]"
          >
            <span
              className="absolute inset-x-0 top-0 h-1"
              style={{ backgroundColor: item.accentHex }}
              aria-hidden="true"
            />
            <p className="truncate text-xs font-medium text-slate-500 group-hover:text-slate-800">
              {item.label}
            </p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${item.color}`}>{item.value}</p>
            <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-slate-400 group-hover:text-[#173782]">
              View <ArrowRight className="h-3 w-3 shrink-0" />
            </p>
          </button>
        ))}
      </div>

      {/* Follow-Up Insights — 3 calm clinical summary cards */}
      <div className="space-y-2.5">
        <div className="grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onOpenPatientsFilter({ status: 'Active', category: 'All', inactivity: 'month' })}
            className="group flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/70"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                  stats.overdueMonth > 0
                    ? 'bg-amber-50 text-amber-700 border border-amber-200/70'
                    : 'bg-slate-100 text-slate-500 border border-slate-200/70'
                }`}
              >
                <Clock className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 truncate">Overdue Follow-ups</p>
                <p className="mt-0.5 text-xs text-slate-400 truncate">Active, &gt; 1 month since visit</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  stats.overdueMonth > 0 ? 'text-amber-700' : 'text-slate-700'
                }`}
              >
                {stats.overdueMonth}
              </span>
              <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#173782]" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenPatientsFilter({ status: 'All', category: 'All', inactivity: 'never' })}
            className="group flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/70"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200/70 bg-slate-100 text-slate-600">
                <UserX className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 truncate">Never Visited</p>
                <p className="mt-0.5 text-xs text-slate-400 truncate">No completed visit logged</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-2xl font-bold tabular-nums text-slate-800">
                {stats.neverVisited}
              </span>
              <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#173782]" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenAppointmentsTab('missed')}
            className="group flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/70"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${
                  stats.missedAppts > 0
                    ? 'border-red-200/70 bg-red-50 text-red-600'
                    : 'border-slate-200/70 bg-slate-100 text-slate-500'
                }`}
              >
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 truncate">Missed Appointments</p>
                <p className="mt-0.5 text-xs text-slate-400 truncate">
                  {stats.missedAppts > 0 ? 'Needs follow-up or reschedule' : 'All caught up'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  stats.missedAppts > 0 ? 'text-red-600' : 'text-slate-700'
                }`}
              >
                {stats.missedAppts}
              </span>
              <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#173782]" />
            </div>
          </button>
        </div>

        {/* Subtle Category & Doctor Color Key */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-[11px] text-slate-500">
          <span className="font-medium uppercase tracking-wider text-slate-400">Legend</span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <span className={`h-2 w-2 rounded-full ${orthoTheme.dotClass}`} />
            Ortho
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
            <span className={`h-2 w-2 rounded-full ${generalTheme.dotClass}`} />
            General
          </span>
          {doctors.filter((d) => d.status === 'Active').slice(0, 5).map((d) => {
            const theme = getDoctorColor(d.doctorId, doctors);
            return (
              <span key={d.doctorId} className="inline-flex items-center gap-1.5 text-slate-600">
                <span className={`h-3 w-1 rounded-full ${theme.barClass}`} />
                {d.doctorName}
              </span>
            );
          })}
        </div>
      </div>

      {/* Missed Appointments prominent section */}
      {missedList.length > 0 && (
        <section className="rounded-xl border border-red-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-red-100 bg-red-50 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-red-800">
                Missed Appointments ({stats.missedAppts})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onOpenAppointmentsTab('missed')}
              className="text-xs font-semibold text-red-700 hover:underline"
            >
              View all missed
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Patient</th>
                  <th className="px-4 py-2.5">Phone</th>
                  <th className="px-4 py-2.5">Doctor</th>
                  <th className="px-4 py-2.5">Scheduled</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {missedList.map((a) => renderRow(a, true))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Today's Appointments */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Today&apos;s Appointments ({todayList.length})
          </h2>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenAppointmentsTab('today')}
              className="text-xs font-semibold text-slate-600 hover:text-[#173782] hover:underline"
            >
              Open full list
            </button>
            <button
              type="button"
              onClick={onShareToday}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#173782] hover:bg-[#eef2fa]"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share / PNG
            </button>
          </div>
        </div>
        {todayList.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            No appointments scheduled for today.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Patient</th>
                  <th className="px-4 py-2.5">Phone</th>
                  <th className="px-4 py-2.5">Doctor</th>
                  <th className="px-4 py-2.5">Time</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {todayList.map((a) => renderRow(a, a.status === 'Missed'))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Upcoming + Recent Notifications 2-column split */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Upcoming Appointments</h2>
            <button
              type="button"
              onClick={() => onOpenAppointmentsTab('upcoming')}
              className="text-xs font-semibold text-[#173782] hover:underline"
            >
              View all
            </button>
          </div>
          {upcomingList.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500">
              No future upcoming appointments scheduled yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">Patient</th>
                    <th className="px-4 py-2.5">Phone</th>
                    <th className="px-4 py-2.5">Doctor</th>
                    <th className="px-4 py-2.5">Date &amp; Time</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {upcomingList.map((a) => renderRow(a))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Recent Notifications</h2>
            <button
              type="button"
              onClick={onOpenNotifications}
              className="text-xs font-semibold text-[#173782] hover:underline"
            >
              View all
            </button>
          </div>
          {recentNotifications.length === 0 ? (
            <div className="flex-1 px-5 py-10 text-center text-sm text-slate-500">
              No alerts recorded yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentNotifications.map((n) => (
                <li key={n.notificationId} className="px-5 py-3.5 hover:bg-slate-50/70">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold ${
                        n.type === 'missed' ? 'text-red-600' : 'text-amber-700'
                      }`}
                    >
                      {n.type === 'missed' ? 'Missed Appointment' : 'Upcoming Reminder'}
                    </span>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {formatDateFriendly(n.scheduledDate, todayStr)} · {formatTime12h(n.scheduledTime)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {n.patientName}{' '}
                    <span className="font-mono text-xs font-normal text-slate-500">
                      ({n.patientId})
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
