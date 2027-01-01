import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import type { Appointment, Doctor, Patient } from '../types';
import {
  buildWhatsAppScheduleText,
  canvasToPngBlob,
  filterAppointmentsForSchedule,
  renderScheduleToCanvas,
} from '../utils/appointmentShare';

interface AppointmentShareModalProps {
  open: boolean;
  clinicName: string;
  initialDate: string;
  todayStr: string;
  initialDoctorId?: string;
  doctors: Doctor[];
  appointments: Appointment[];
  patients: Patient[];
  onClose: () => void;
}

export const AppointmentShareModal: React.FC<AppointmentShareModalProps> = ({
  open,
  clinicName,
  initialDate,
  todayStr,
  initialDoctorId = 'All',
  doctors,
  appointments,
  patients,
  onClose,
}) => {
  const [date, setDate] = useState(initialDate || todayStr);
  const [doctorName, setDoctorName] = useState('All');
  const [includePhones, setIncludePhones] = useState(true);
  const [includeInactiveStatuses, setIncludeInactiveStatuses] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const patientsById = useMemo(
    () => new Map(patients.map((p) => [p.patientId.trim().toUpperCase(), p])),
    [patients]
  );

  useEffect(() => {
    if (!open) return;
    setDate(initialDate || todayStr);
    const matchedDoc =
      initialDoctorId && initialDoctorId !== 'All'
        ? doctors.find((d) => d.doctorId === initialDoctorId)?.doctorName || 'All'
        : 'All';
    setDoctorName(matchedDoc);
    setFeedback(null);
    setError(null);
  }, [open, initialDate, todayStr, initialDoctorId, doctors]);

  const options = useMemo(
    () => ({
      clinicName,
      date,
      todayStr,
      doctorName,
      appointments,
      patientsById,
      includePhones,
      includeInactiveStatuses,
    }),
    [clinicName, date, todayStr, doctorName, appointments, patientsById, includePhones, includeInactiveStatuses]
  );

  const matchingCount = useMemo(() => filterAppointmentsForSchedule(options).length, [options]);

  useEffect(() => {
    if (!open) return;
    try {
      const canvas = renderScheduleToCanvas(options);
      setPreviewUrl(canvas.toDataURL('image/png'));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not render schedule preview.');
    }
  }, [open, options]);

  if (!open) return null;

  const flash = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const fileName = `appointments-${date}${doctorName !== 'All' ? `-${doctorName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.png`;

  const handleDownloadPng = async () => {
    setBusy(true);
    setError(null);
    try {
      const canvas = renderScheduleToCanvas(options);
      const blob = await canvasToPngBlob(canvas);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
      flash(`Downloaded ${fileName} — ready to send on WhatsApp.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download PNG.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyText = async () => {
    setError(null);
    const text = buildWhatsAppScheduleText(options);
    try {
      await navigator.clipboard.writeText(text);
      flash('Copied WhatsApp message text to clipboard.');
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      flash('Copied WhatsApp message text to clipboard.');
    }
  };

  const handleNativeShare = async () => {
    setBusy(true);
    setError(null);
    try {
      const canvas = renderScheduleToCanvas(options);
      const blob = await canvasToPngBlob(canvas);
      const file = new File([blob], fileName, { type: 'image/png' });
      const text = buildWhatsAppScheduleText(options);

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: `${clinicName} — ${date}`,
          text,
        });
        flash('Shared schedule image.');
      } else if (navigator.share) {
        await navigator.share({
          title: `${clinicName} — ${date}`,
          text,
        });
        flash('Shared schedule text.');
      } else {
        await handleDownloadPng();
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setError('Could not open share dialog — use Download PNG or Copy WhatsApp Text instead.');
      }
    } finally {
      setBusy(false);
    }
  };

  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-schedule-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="share-schedule-title" className="text-lg font-semibold text-slate-900">
              Share Appointment List / Download PNG
            </h2>
            <p className="text-xs text-slate-500">
              Export a clean image or formatted text list to share on WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Controls */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="share-date" className="block text-xs font-semibold text-slate-600">
                Date
              </label>
              <input
                id="share-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="share-doctor" className="block text-xs font-semibold text-slate-600">
                Doctor
              </label>
              <select
                id="share-doctor"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="All">All Doctors</option>
                {doctors.map((d) => (
                  <option key={d.doctorId} value={d.doctorName}>
                    {d.doctorName}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col justify-end gap-2 text-xs text-slate-700 pb-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePhones}
                  onChange={(e) => setIncludePhones(e.target.checked)}
                  className="rounded border-slate-300 text-[#173782]"
                />
                Include phone numbers
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInactiveStatuses}
                  onChange={(e) => setIncludeInactiveStatuses(e.target.checked)}
                  className="rounded border-slate-300 text-[#173782]"
                />
                Include cancelled &amp; rescheduled
              </label>
            </div>
          </div>

          <p className="text-xs text-slate-500 tabular-nums">
            Showing <strong className="font-semibold text-slate-800">{matchingCount}</strong>{' '}
            appointment{matchingCount === 1 ? '' : 's'} for this selection.
          </p>
        </div>

        {/* Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-100 px-6 py-5 flex justify-center">
          {error && (
            <div role="alert" className="self-start w-full rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {!error && previewUrl && (
            <img
              src={previewUrl}
              alt={`Appointment schedule preview for ${date}`}
              className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white shadow-sm object-contain self-start"
            />
          )}
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-4">
          <div className="min-h-[20px] text-xs font-medium text-emerald-700">
            {feedback && (
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5" />
                {feedback}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleCopyText()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-4 w-4" />
              Copy WhatsApp Text
            </button>

            {canNativeShare && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleNativeShare()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#173782] bg-white px-4 py-2 text-sm font-semibold text-[#173782] hover:bg-[#eef2fa] disabled:opacity-60"
              >
                <Share2 className="h-4 w-4" />
                Share
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDownloadPng()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {busy ? 'Preparing...' : 'Download PNG'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
