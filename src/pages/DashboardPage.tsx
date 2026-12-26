import React, { useMemo } from 'react';
import { AlertCircle, CalendarPlus, Check, Upload, UserPlus } from 'lucide-react';
import type {
  Appointment,
  NotificationRecord,
  Patient,
  UserRole,
} from '../types';
import {
  addDaysToDateString,
  formatDateFriendly,
  formatTime12h,
  getLocalDateString,
  sortAppointmentsChronologically,
} from '../utils/appointmentLogic';
import { AppointmentStatusLabel, CategoryLabel } from '../components/StatusLabels';

interface DashboardPageProps {
  patients: Patient[];
  appointments: Appointment[];
  notifications: NotificationRecord[];
  timeZone: string;
  userRole: UserRole;
  onAddPatient: () => void;
  onImportPatients: () => void;
  onScheduleAppointment: () => void;
  onViewPatient: (patientId: string) => void;
  onUpdateAppointmentStatus: (appt: Appointment, status: Appointment['status']) => void;
  onRescheduleAppointment: (appt: Appointment) => void;
  onOpenNotifications: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  patients,
  appointments,
  notifications,
  timeZone,
  userRole,
  onAddPatient,
  onImportPatients,
  onScheduleAppointment,
  onViewPatient,
  onUpdateAppointmentStatus,
  onRescheduleAppointment,
  onOpenNotifications,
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
    const todayAppts = appointments.filter((a) => a.date === todayStr && a.status !== 'Rescheduled').length;
    const upcomingAppts = appointments.filter((a) => a.status === 'Upcoming').length;
    const missedAppts = appointments.filter((a) => a.status === 'Missed').length;
    return {
      totalPatients: patients.length,
      active,
      inactive,
      ortho,
      general,
      todayAppts,
      upcomingAppts,
      missedAppts,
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
    return (
      <tr
        key={appt.appointmentId}
        className={`hover:bg-slate-50/70 ${highlightMissed ? 'bg-red-50/35' : ''}`}
      >
        <td className="px-4 py-3 whitespace-nowrap">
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
        </td>
        <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
          {patient?.phone1 || '—'}
        </td>
        <td className="px-4 py-3 text-sm text-slate-700 whitespace-nowrap">
          {appt.doctorName}
        </td>
        <td className="px-4 py-3 text-sm text-slate-800 tabular-nums whitespace-nowrap">
          <div>{formatDateFriendly(appt.date, todayStr)}</div>
          <div className="text-xs text-slate-500">{formatTime12h(appt.time)}</div>
        </td>
        <td className="px-4 py-3 whitespace-nowrap">
          <AppointmentStatusLabel status={appt.status} />
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          <div className="inline-flex items-center gap-2 text-xs font-medium">
            {appt.status === 'Upcoming' && (
              <button
                type="button"
                onClick={() => onUpdateAppointmentStatus(appt, 'Completed')}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700 hover:bg-emerald-100"
              >
                <Check className="h-3.5 w-3.5" />
                Complete
              </button>
            )}
            {canManage && (appt.status === 'Upcoming' || appt.status === 'Missed') && (
              <button
                type="button"
                onClick={() => onRescheduleAppointment(appt)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
              >
                Reschedule
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  };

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

      {/* Statistics strip (flat hairline bordered grid — single elevation) */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 sm:grid-cols-4 lg:grid-cols-8">
        {[
          { label: 'Total Patients', value: stats.totalPatients, color: 'text-slate-900' },
          { label: 'Active', value: stats.active, color: 'text-emerald-700' },
          { label: 'Inactive', value: stats.inactive, color: 'text-slate-500' },
          { label: 'Ortho', value: stats.ortho, color: 'text-[#173782]' },
          { label: 'General', value: stats.general, color: 'text-slate-800' },
          { label: 'Today', value: stats.todayAppts, color: 'text-[#173782]' },
          { label: 'Upcoming', value: stats.upcomingAppts, color: 'text-amber-700' },
          { label: 'Missed', value: stats.missedAppts, color: stats.missedAppts > 0 ? 'text-red-600' : 'text-slate-900' },
        ].map((item) => (
          <div key={item.label} className="bg-white px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500 whitespace-nowrap">{item.label}</p>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${item.color}`}>{item.value}</p>
          </div>
        ))}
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
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Today&apos;s Appointments ({todayList.length})
          </h2>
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
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Upcoming Appointments</h2>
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
