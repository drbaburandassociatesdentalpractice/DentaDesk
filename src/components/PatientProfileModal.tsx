import React from 'react';
import { CalendarPlus, Edit2, Phone, X } from 'lucide-react';
import type { Appointment, Patient, UserRole } from '../types';
import {
  computePatientStats,
  formatDateFriendly,
  formatTime12h,
  getLocalDateString,
  sortAppointmentsChronologically,
} from '../utils/appointmentLogic';
import { getAllPatientPhones } from '../utils/patientLogic';
import { AppointmentStatusLabel, CategoryLabel, PatientStatusLabel } from './StatusLabels';

interface PatientProfileModalProps {
  patient: Patient | null;
  appointments: Appointment[];
  timeZone: string;
  userRole: UserRole;
  onClose: () => void;
  onEdit: (patient: Patient) => void;
  onBookAppointment: (patientId: string) => void;
  onUpdateAppointmentStatus: (appt: Appointment, status: Appointment['status']) => void;
  onRescheduleAppointment: (appt: Appointment) => void;
}

export const PatientProfileModal: React.FC<PatientProfileModalProps> = ({
  patient,
  appointments,
  timeZone,
  userRole,
  onClose,
  onEdit,
  onBookAppointment,
  onUpdateAppointmentStatus,
  onRescheduleAppointment,
}) => {
  if (!patient) return null;

  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const todayStr = getLocalDateString(new Date(), timeZone);
  const stats = computePatientStats(appointments, patient.patientId, Date.now(), timeZone);
  const history = sortAppointmentsChronologically(
    appointments.filter(
      (a) => a.patientId.trim().toUpperCase() === patient.patientId.trim().toUpperCase()
    ),
    'desc'
  );
  const phones = getAllPatientPhones(patient);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-profile-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono tabular-nums">{patient.patientId}</span>
              <span aria-hidden="true">·</span>
              <CategoryLabel category={patient.category} />
              <span aria-hidden="true">·</span>
              <PatientStatusLabel status={patient.status} />
            </div>
            <h2
              id="patient-profile-title"
              className="mt-1 text-2xl font-bold tracking-tight text-slate-900 truncate"
            >
              {patient.patientName}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
              {phones.length === 0 ? (
                <span className="text-slate-400">No phone numbers recorded</span>
              ) : (
                phones.map((ph, i) => (
                  <span key={`${ph}-${i}`} className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    {ph}
                  </span>
                ))
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close patient profile"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Actions + 4 Summary Stats */}
        <div className="overflow-y-auto px-6 py-5 space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => onBookAppointment(patient.patientId)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
                >
                  <CalendarPlus className="h-4 w-4" />
                  Book Appointment
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(patient)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Edit2 className="h-4 w-4" />
                  Edit Patient
                </button>
              </>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-y border-slate-200 py-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Last Visit</p>
              <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                {stats.lastVisit
                  ? `${formatDateFriendly(stats.lastVisit.date, todayStr)}`
                  : 'None yet'}
              </p>
              {stats.lastVisit && (
                <p className="text-xs text-slate-500">{stats.lastVisit.doctorName}</p>
              )}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Next Appointment</p>
              <p className="mt-1 text-sm font-semibold text-[#173782] tabular-nums">
                {stats.nextAppointment
                  ? `${formatDateFriendly(stats.nextAppointment.date, todayStr)}`
                  : 'None scheduled'}
              </p>
              {stats.nextAppointment && (
                <p className="text-xs text-slate-500 tabular-nums">
                  {formatTime12h(stats.nextAppointment.time)} · {stats.nextAppointment.doctorName}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Total Appointments</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {stats.totalAppointments}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">Missed Appointments</p>
              <p
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  stats.missedAppointments > 0 ? 'text-red-600' : 'text-slate-900'
                }`}
              >
                {stats.missedAppointments}
              </p>
            </div>
          </div>

          {/* Complete Appointment History */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Appointment History
            </h3>
            {history.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                No appointments recorded for this patient yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">Date &amp; Time</th>
                      <th className="px-3.5 py-2.5">Doctor</th>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5">Notes</th>
                      <th className="px-3.5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((a) => (
                      <tr key={a.appointmentId} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 tabular-nums whitespace-nowrap">
                          <div className="font-medium text-slate-900">
                            {formatDateFriendly(a.date, todayStr)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {formatTime12h(a.time)} · {a.durationMinutes} min
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700">{a.doctorName}</td>
                        <td className="px-3.5 py-2.5">
                          <AppointmentStatusLabel status={a.status} />
                          {a.originalAppointmentId && (
                            <div className="text-xs text-slate-400 font-mono">
                              from {a.originalAppointmentId}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-slate-600 max-w-[180px] truncate">
                          {a.notes || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2 text-xs font-medium">
                            {a.status === 'Upcoming' && (
                              <button
                                type="button"
                                onClick={() => onUpdateAppointmentStatus(a, 'Completed')}
                                className="text-emerald-700 hover:underline"
                              >
                                Complete
                              </button>
                            )}
                            {canManage && (a.status === 'Upcoming' || a.status === 'Missed') && (
                              <button
                                type="button"
                                onClick={() => onRescheduleAppointment(a)}
                                className="text-[#173782] hover:underline"
                              >
                                Reschedule
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
