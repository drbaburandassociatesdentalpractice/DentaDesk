import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Appointment, Doctor, Patient } from '../types';
import { formatAgeFromDob, matchesPatientSearch } from '../utils/patientLogic';
import { getLocalDateString } from '../utils/appointmentLogic';

interface AppointmentFormModalProps {
  open: boolean;
  mode: 'create' | 'edit' | 'reschedule';
  patients: Patient[];
  doctors: Doctor[];
  initialPatientId?: string;
  targetAppointment?: Appointment | null;
  defaultDurationMinutes: number;
  timeZone: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    patientId: string;
    doctorId: string;
    date: string;
    time: string;
    durationMinutes: number;
    notes: string;
  }) => Promise<void>;
}

export const AppointmentFormModal: React.FC<AppointmentFormModalProps> = ({
  open,
  mode,
  patients,
  doctors,
  initialPatientId,
  targetAppointment,
  defaultDurationMinutes,
  timeZone,
  busy,
  onClose,
  onSubmit,
}) => {
  const [patientQuery, setPatientQuery] = useState('');
  const [patientId, setPatientId] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);
  const [isChangingPatient, setIsChangingPatient] = useState(false);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('10:00');
  const [durationMinutes, setDurationMinutes] = useState(defaultDurationMinutes);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const pickerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const activeDoctors = useMemo(
    () => doctors.filter((d) => d.status === 'Active' || d.doctorId === targetAppointment?.doctorId),
    [doctors, targetAppointment]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowDropdown(false);
    setIsChangingPatient(false);
    const today = getLocalDateString(new Date(), timeZone);
    if ((mode === 'edit' || mode === 'reschedule') && targetAppointment) {
      setPatientId(targetAppointment.patientId);
      setPatientQuery('');
      setDoctorId(targetAppointment.doctorId);
      setDate(targetAppointment.date);
      setTime(targetAppointment.time);
      setDurationMinutes(targetAppointment.durationMinutes);
      setNotes(targetAppointment.notes);
    } else {
      const preselect = initialPatientId
        ? patients.find((p) => p.patientId === initialPatientId)
        : undefined;
      setPatientId(preselect?.patientId || '');
      setPatientQuery('');
      setDoctorId(activeDoctors[0]?.doctorId || '');
      setDate(today);
      setTime('10:00');
      setDurationMinutes(defaultDurationMinutes);
      setNotes('');
    }
  }, [open, mode, initialPatientId, targetAppointment, defaultDurationMinutes, timeZone]);

  useEffect(() => {
    if (!showDropdown) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
        setIsChangingPatient(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowDropdown(false);
        setIsChangingPatient(false);
        searchInputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showDropdown]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.patientId === patientId) || null,
    [patients, patientId]
  );

  const filteredPatients = useMemo(() => {
    const q = patientQuery.trim();
    const list = !q
      ? patients.slice(0, 20)
      : patients.filter((p) => matchesPatientSearch(p, q)).slice(0, 25);
    return list;
  }, [patients, patientQuery]);

  if (!open) return null;

  const handleSelectPatient = (p: Patient) => {
    setPatientId(p.patientId);
    setPatientQuery('');
    setShowDropdown(false);
    setIsChangingPatient(false);
    searchInputRef.current?.blur();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!patientId) {
      setError('Please select a patient.');
      return;
    }
    if (!doctorId) {
      setError('Please select a doctor.');
      return;
    }
    if (!date || !time) {
      setError('Please choose both date and time.');
      return;
    }
    try {
      await onSubmit({
        patientId,
        doctorId,
        date,
        time,
        durationMinutes: Number(durationMinutes) || defaultDurationMinutes,
        notes: notes.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save appointment.');
    }
  };

  const heading =
    mode === 'reschedule'
      ? 'Reschedule Appointment'
      : mode === 'edit'
      ? 'Edit Appointment'
      : 'Schedule Appointment';

  const showSelectedCard = Boolean(selectedPatient) && !isChangingPatient;
  const selectedAge = selectedPatient?.dob ? formatAgeFromDob(selectedPatient.dob) : '';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="appt-form-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="appt-form-title" className="text-lg font-semibold text-slate-900">
            {heading}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close appointment form"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          {mode === 'reschedule' && targetAppointment && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              The original appointment (<span className="font-mono">{targetAppointment.appointmentId}</span>) will be kept in history as <strong>Rescheduled</strong>, and a new linked appointment will be created.
            </div>
          )}

          {/* Searchable Patient Selector */}
          <div ref={pickerRef} className="relative">
            <label htmlFor="af-patient-search" className="block text-sm font-medium text-slate-700">
              Patient <span className="text-red-500">*</span>
            </label>

            {showSelectedCard && selectedPatient ? (
              <div className="mt-1.5 flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">
                    {selectedPatient.patientName}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    <span className="font-mono tabular-nums">{selectedPatient.patientId}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-medium text-[#173782]">{selectedPatient.category}</span>
                    {selectedAge && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>{selectedAge}</span>
                      </>
                    )}
                    {selectedPatient.phone1 && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">{selectedPatient.phone1}</span>
                      </>
                    )}
                  </p>
                </div>
                {mode === 'create' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsChangingPatient(true);
                      setPatientQuery('');
                      setShowDropdown(true);
                      window.setTimeout(() => searchInputRef.current?.focus(), 0);
                    }}
                    className="shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Change
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="relative mt-1.5">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    id="af-patient-search"
                    type="text"
                    disabled={mode !== 'create'}
                    value={patientQuery}
                    onFocus={() => {
                      if (mode === 'create') setShowDropdown(true);
                    }}
                    onChange={(e) => {
                      setPatientQuery(e.target.value);
                      setShowDropdown(true);
                    }}
                    placeholder="Search by Patient ID, name, or phone..."
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-16 py-2 text-sm text-slate-900 disabled:bg-slate-50"
                  />
                  {selectedPatient && isChangingPatient && (
                    <button
                      type="button"
                      onClick={() => {
                        setPatientQuery('');
                        setShowDropdown(false);
                        setIsChangingPatient(false);
                      }}
                      className="absolute right-2 top-1.5 rounded px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>

                {showDropdown && mode === 'create' && (
                  <div className="absolute z-30 mt-1 max-h-52 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                    {filteredPatients.length === 0 ? (
                      <p className="px-3.5 py-3 text-xs text-slate-500">No matching patients found.</p>
                    ) : (
                      filteredPatients.map((p) => {
                        const age = p.dob ? formatAgeFromDob(p.dob) : '';
                        return (
                          <button
                            key={p.patientId}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectPatient(p);
                            }}
                            onClick={() => handleSelectPatient(p)}
                            className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-sm hover:bg-[#eef2fa] cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-slate-900">{p.patientName}</p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {p.patientId}
                                {age ? ` · ${age}` : ''} · {p.phone1 || 'No phone'}
                              </p>
                            </div>
                            <span className="shrink-0 text-xs font-medium text-[#173782]">
                              {p.category}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <label htmlFor="af-doctor" className="block text-sm font-medium text-slate-700">
              Doctor <span className="text-red-500">*</span>
            </label>
            <select
              id="af-doctor"
              required
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {activeDoctors.length === 0 && (
                <option value="">No active doctors — add a doctor first</option>
              )}
              {activeDoctors.map((d) => (
                <option key={d.doctorId} value={d.doctorId}>
                  {d.doctorName}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="af-date" className="block text-sm font-medium text-slate-700">
                Date <span className="text-red-500">*</span>
              </label>
              <input
                id="af-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="af-time" className="block text-sm font-medium text-slate-700">
                Time <span className="text-red-500">*</span>
              </label>
              <input
                id="af-time"
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="af-duration" className="block text-sm font-medium text-slate-700">
                Duration
              </label>
              <select
                id="af-duration"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900"
              >
                {[15, 20, 30, 45, 60, 90, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="af-notes" className="block text-sm font-medium text-slate-700">
              Appointment Note (Optional)
            </label>
            <textarea
              id="af-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Write a specific note for this appointment..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#173782] focus:outline-none focus:ring-2 focus:ring-[#173782]/15"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || activeDoctors.length === 0}
              className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
            >
              {busy
                ? 'Saving...'
                : mode === 'reschedule'
                ? 'Confirm Reschedule'
                : mode === 'edit'
                ? 'Save Changes'
                : 'Schedule Appointment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
