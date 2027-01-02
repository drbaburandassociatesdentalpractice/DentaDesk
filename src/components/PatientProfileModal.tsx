import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Edit2,
  Cake,
  Lock,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  Stethoscope,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type { Appointment, Doctor, Family, Patient, PatientNote, UserRole } from '../types';
import {
  computePatientStats,
  formatDateFriendly,
  formatDateTimeLive,
  formatDaysAgo,
  formatTime12h,
  getDaysSinceLastVisit,
  getLocalDateString,
  sortAppointmentsChronologically,
} from '../utils/appointmentLogic';
import { getCategoryColor, getDoctorColor } from '../utils/colorUtils';
import { formatAgeFromDob, getAllPatientPhones } from '../utils/patientLogic';
import {
  AppointmentStatusLabel,
  CategoryLabel,
  DoctorLabel,
  PatientStatusLabel,
} from './StatusLabels';
import { RowActionsMenu, type RowActionItem } from './RowActionsMenu';

interface PatientProfileModalProps {
  patient: Patient | null;
  appointments: Appointment[];
  doctors: Doctor[];
  families: Family[];
  allPatients: Patient[];
  patientNotes: PatientNote[];
  timeZone: string;
  userRole: UserRole;
  currentUserName: string;
  allowDoctorNotes: boolean;
  busy?: boolean;
  onClose: () => void;
  onEdit: (patient: Patient) => void;
  onDeletePatient: (patient: Patient) => void;
  onBookAppointment: (patientId: string) => void;
  onEditAppointment: (appt: Appointment) => void;
  onUpdateAppointmentStatus: (appt: Appointment, status: Appointment['status']) => void;
  onRescheduleAppointment: (appt: Appointment) => void;
  onAddNote: (
    patientId: string,
    payload: {
      content: string;
      authorType: 'staff' | 'doctor';
      authorName: string;
      authorDoctorId?: string;
    }
  ) => Promise<void>;
  onDeleteNote: (patientId: string, noteId: string) => Promise<void>;
  onOpenFamily?: (familyId: string) => void;
}

export const PatientProfileModal: React.FC<PatientProfileModalProps> = ({
  patient,
  appointments,
  doctors,
  families,
  allPatients,
  patientNotes,
  timeZone,
  userRole,
  currentUserName,
  allowDoctorNotes,
  busy = false,
  onClose,
  onEdit,
  onDeletePatient,
  onBookAppointment,
  onEditAppointment,
  onUpdateAppointmentStatus,
  onRescheduleAppointment,
  onAddNote,
  onDeleteNote,
  onOpenFamily,
}) => {
  const [noteText, setNoteText] = useState('');
  const [postedByValue, setPostedByValue] = useState('staff::current');
  const [postingNote, setPostingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [liveClock, setLiveClock] = useState(() => new Date().toISOString());

  useEffect(() => {
    if (!patient) return;
    setNoteText('');
    setNoteError(null);
    setPostedByValue('staff::current');
    setLiveClock(new Date().toISOString());
    const id = window.setInterval(() => setLiveClock(new Date().toISOString()), 15_000);
    return () => window.clearInterval(id);
  }, [patient?.patientId]);

  const notesForPatient = useMemo(() => {
    if (!patient) return [];
    const target = patient.patientId.trim().toUpperCase();
    return patientNotes
      .filter((n) => n.patientId.trim().toUpperCase() === target)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [patient, patientNotes]);

  const family = useMemo(() => {
    if (!patient?.familyId) return null;
    return families.find((f) => f.familyId === patient.familyId) || null;
  }, [patient?.familyId, families]);

  const familyMemberCount = useMemo(() => {
    if (!family) return 0;
    return allPatients.filter((p) => p.familyId === family.familyId).length;
  }, [family, allPatients]);

  if (!patient) return null;

  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const doctorNotesBlocked = userRole === 'Doctor' && !allowDoctorNotes;
  const activeDoctors = doctors.filter((d) => d.status === 'Active');
  const todayStr = getLocalDateString(new Date(), timeZone);
  const stats = computePatientStats(appointments, patient.patientId, Date.now(), timeZone);
  const daysSinceLastVisit = getDaysSinceLastVisit(appointments, patient.patientId, todayStr);
  const history = sortAppointmentsChronologically(
    appointments.filter(
      (a) => a.patientId.trim().toUpperCase() === patient.patientId.trim().toUpperCase()
    ),
    'desc'
  );
  const phones = getAllPatientPhones(patient);
  const catTheme = getCategoryColor(patient.category);

  const handlePostNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (doctorNotesBlocked) {
      setNoteError('Doctor accounts cannot post notes (disabled in Settings).');
      return;
    }
    const content = noteText.trim();
    if (!content) {
      setNoteError('Please enter a note before posting.');
      return;
    }

    let authorType: 'staff' | 'doctor' = 'staff';
    let authorName = currentUserName || 'Staff';
    let authorDoctorId: string | undefined;

    if (postedByValue.startsWith('doctor::')) {
      const docId = postedByValue.slice('doctor::'.length);
      const doc = doctors.find((d) => d.doctorId === docId);
      if (doc) {
        authorType = 'doctor';
        authorName = doc.doctorName;
        authorDoctorId = doc.doctorId;
      }
    } else if (postedByValue === 'staff::reception') {
      authorName = 'Reception Desk';
    } else if (postedByValue === 'staff::admin') {
      authorName = 'Administrator';
    }

    setPostingNote(true);
    setNoteError(null);
    try {
      await onAddNote(patient.patientId, {
        content,
        authorType,
        authorName,
        authorDoctorId,
      });
      setNoteText('');
      setLiveClock(new Date().toISOString());
    } catch (err) {
      setNoteError(err instanceof Error ? err.message : 'Failed to post note.');
    } finally {
      setPostingNote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="patient-profile-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Category color accent bar */}
        <div className="h-1.5 w-full shrink-0" style={{ backgroundColor: catTheme.hex }} />

        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono tabular-nums">{patient.patientId}</span>
              <span aria-hidden="true">·</span>
              <CategoryLabel category={patient.category} />
              <span aria-hidden="true">·</span>
              <PatientStatusLabel status={patient.status} />
              {family && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenFamily?.(family.familyId)}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors cursor-pointer"
                  >
                    <Users className="h-3 w-3" />
                    {family.familyName} ({familyMemberCount})
                  </button>
                </>
              )}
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
                  <span
                    key={`${ph}-${i}`}
                    className="inline-flex items-center gap-1.5 font-mono tabular-nums"
                  >
                    <Phone className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    {ph}
                  </span>
                ))
              )}
            </div>
            {(patient.dob || patient.emailAddress || patient.address) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                {patient.dob && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Cake className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    DOB: {patient.dob}
                    {formatAgeFromDob(patient.dob) && (
                      <span className="font-semibold text-slate-800">
                        ({formatAgeFromDob(patient.dob)})
                      </span>
                    )}
                  </span>
                )}
                {patient.emailAddress && (
                  <span className="inline-flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    {patient.emailAddress}
                  </span>
                )}
                {patient.address && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    {patient.address}
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close patient profile"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Actions + Stats + Live Notes + Appointment History */}
        <div className="overflow-y-auto px-6 py-5 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {canManage && (
                <>
                  <button
                    type="button"
                    onClick={() => onBookAppointment(patient.patientId)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68] cursor-pointer"
                  >
                    <CalendarPlus className="h-4 w-4" />
                    Book Appointment
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdit(patient)}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit2 className="h-4 w-4" />
                    Edit Patient
                  </button>
                </>
              )}
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => onDeletePatient(patient)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Move to Trash
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 border-y border-slate-200 py-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Last Visit</p>
              <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                {stats.lastVisit
                  ? `${formatDateFriendly(stats.lastVisit.date, todayStr)}`
                  : 'Never visited'}
              </p>
              <p className="text-xs text-slate-500">
                {stats.lastVisit
                  ? `${formatDaysAgo(daysSinceLastVisit)} · ${stats.lastVisit.doctorName}`
                  : 'No completed visits yet'}
              </p>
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

          {/* Live Timestamped Patient Notes */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Patient Notes ({notesForPatient.length})
              </h3>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#173782]" />
                Live stamp: {formatDateTimeLive(liveClock, timeZone)}
              </span>
            </div>

            {doctorNotesBlocked ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                <Lock className="h-4 w-4 text-slate-400 shrink-0" />
                <span>
                  Posting and deleting notes is currently disabled for Doctor-role accounts. Ask an
                  Administrator to enable it in Settings.
                </span>
              </div>
            ) : (
              <form
                onSubmit={handlePostNote}
                className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="note-posted-by"
                    className="text-xs font-semibold text-slate-600"
                  >
                    Posted by
                  </label>
                  <select
                    id="note-posted-by"
                    value={postedByValue}
                    onChange={(e) => setPostedByValue(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#173782] focus:outline-none focus:ring-2 focus:ring-[#173782]/15"
                  >
                    <optgroup label="Clinic Staff">
                      <option value="staff::current">
                        {currentUserName || 'Signed-in User'} (Current)
                      </option>
                      <option value="staff::admin">Administrator</option>
                      <option value="staff::reception">Reception Desk</option>
                    </optgroup>
                    {activeDoctors.length > 0 && (
                      <optgroup label="Doctors">
                        {activeDoctors.map((doc) => (
                          <option key={doc.doctorId} value={`doctor::${doc.doctorId}`}>
                            {doc.doctorName}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Write a clinical or follow-up note (saved with exact live date & time)..."
                  aria-label="New patient note"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#173782] focus:outline-none focus:ring-2 focus:ring-[#173782]/15"
                />
                {noteError && (
                  <p role="alert" className="text-xs font-medium text-red-600">
                    {noteError}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Automatically stamped with live clinic date &amp; time.
                  </span>
                  <button
                    type="submit"
                    disabled={postingNote || busy || !noteText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#173782] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#122b68] disabled:opacity-50 cursor-pointer"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    {postingNote ? 'Posting...' : 'Post Note'}
                  </button>
                </div>
              </form>
            )}

            {notesForPatient.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-4 text-center text-xs text-slate-500">
                No profile notes posted yet. Use the box above to add a dated note anytime.
              </p>
            ) : (
              <ul className="space-y-2">
                {notesForPatient.map((n) => {
                  const isDoc = n.authorType === 'doctor';
                  const docTheme = isDoc
                    ? getDoctorColor(n.authorDoctorId || n.authorName, doctors)
                    : null;
                  return (
                    <li
                      key={n.noteId}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-3 border-l-4"
                      style={{ borderLeftColor: docTheme ? docTheme.hex : catTheme.hex }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">
                          {n.content}
                        </p>
                        {!doctorNotesBlocked && (
                          <button
                            type="button"
                            onClick={() => void onDeleteNote(patient.patientId, n.noteId)}
                            title="Move note to Trash"
                            aria-label="Move note to Trash"
                            className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                        <span className="font-medium text-slate-700">
                          {formatDateTimeLive(n.createdAt, timeZone)}
                        </span>
                        {n.authorName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                              {docTheme ? (
                                <>
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ backgroundColor: docTheme.hex }}
                                  />
                                  <Stethoscope className="h-3 w-3 text-slate-500" />
                                </>
                              ) : (
                                <UserCheck className="h-3 w-3 text-slate-500" />
                              )}
                              {n.authorName}
                            </span>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Complete Appointment History */}
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-3">
              Appointment History ({history.length})
            </h3>
            {history.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                No appointments recorded for this patient yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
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
                    {history.map((a) => {
                      const docTheme = getDoctorColor(a.doctorId || a.doctorName, doctors);
                      const menuItems: RowActionItem[] = [
                        {
                          label: a.notes ? 'Edit Note / Details' : 'Add Note',
                          icon: <Edit2 className="h-3.5 w-3.5" />,
                          onClick: () => onEditAppointment(a),
                        },
                      ];
                      if (canManage && (a.status === 'Upcoming' || a.status === 'Missed')) {
                        menuItems.push({
                          label: 'Reschedule',
                          icon: <CalendarClock className="h-3.5 w-3.5" />,
                          onClick: () => onRescheduleAppointment(a),
                        });
                      }
                      return (
                        <tr key={a.appointmentId} className="hover:bg-slate-50/70">
                          <td
                            className="px-3.5 py-2.5 tabular-nums whitespace-nowrap border-l-4"
                            style={{
                              borderLeftColor: a.status === 'Missed' ? '#dc2626' : docTheme.hex,
                            }}
                          >
                            <div className="font-medium text-slate-900">
                              {formatDateFriendly(a.date, todayStr)}
                            </div>
                            <div className="text-xs text-slate-500">
                              {formatTime12h(a.time)} · {a.durationMinutes} min
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5">
                            <DoctorLabel
                              doctorId={a.doctorId}
                              doctorName={a.doctorName}
                              doctors={doctors}
                            />
                          </td>
                          <td className="px-3.5 py-2.5">
                            <AppointmentStatusLabel status={a.status} />
                            {a.originalAppointmentId && (
                              <div className="text-xs text-slate-400 font-mono">
                                from {a.originalAppointmentId}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-xs text-slate-600 max-w-[180px]">
                            {a.notes ? (
                              <p className="line-clamp-2 whitespace-pre-wrap">{a.notes}</p>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <RowActionsMenu
                              ariaLabel={`Actions for appointment ${a.appointmentId}`}
                              primaryAction={
                                a.status === 'Upcoming'
                                  ? {
                                      label: 'Complete',
                                      onClick: () => onUpdateAppointmentStatus(a, 'Completed'),
                                    }
                                  : undefined
                              }
                              items={
                                a.status === 'Upcoming'
                                  ? menuItems
                                  : [
                                      ...menuItems,
                                      ...(a.status === 'Missed'
                                        ? [
                                            {
                                              label: 'Mark Completed',
                                              icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                                              onClick: () =>
                                                onUpdateAppointmentStatus(a, 'Completed'),
                                            },
                                          ]
                                        : []),
                                    ]
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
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
