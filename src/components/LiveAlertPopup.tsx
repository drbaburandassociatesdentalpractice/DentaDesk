import React from 'react';
import { AlertCircle, BellRing, Check, CalendarClock, User, X } from 'lucide-react';
import type { NotificationRecord } from '../types';
import { formatDateFriendly, formatTime12h } from '../utils/appointmentLogic';

interface LiveAlertPopupProps {
  alerts: NotificationRecord[];
  todayDateStr: string;
  onViewPatient: (patientId: string) => void;
  onMarkCompleted: (alert: NotificationRecord) => void;
  onReschedule: (alert: NotificationRecord) => void;
  onDismiss: (alert: NotificationRecord) => void;
  busyId: string | null;
}

export const LiveAlertPopup: React.FC<LiveAlertPopupProps> = ({
  alerts,
  todayDateStr,
  onViewPatient,
  onMarkCompleted,
  onReschedule,
  onDismiss,
  busyId,
}) => {
  if (alerts.length === 0) return null;

  // Show the highest priority alert prominently (missed first, then soonest upcoming)
  const sorted = [...alerts].sort((a, b) => {
    const rank = (t: NotificationRecord['type']) =>
      t === 'missed' ? 0 : t === 'upcoming_15m' ? 1 : t === 'upcoming_1h' ? 2 : 3;
    return rank(a.type) - rank(b.type);
  });

  const active = sorted[0];
  const isMissed = active.type === 'missed';
  const remainingCount = sorted.length - 1;
  const busy = busyId === active.notificationId;

  return (
    <div
      className="fixed bottom-4 right-4 z-[90] w-[calc(100vw-2rem)] max-w-sm rounded-xl border bg-white shadow-xl transition-all"
      style={{ borderColor: isMissed ? '#fecaca' : '#fde68a' }}
      role="alertdialog"
      aria-live="assertive"
      aria-label={isMissed ? 'Missed appointment alert' : 'Upcoming appointment alert'}
    >
      <div
        className={`flex items-center justify-between gap-3 rounded-t-xl border-b px-4 py-3 ${
          isMissed
            ? 'border-red-100 bg-red-50 text-red-800'
            : 'border-amber-100 bg-amber-50 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-bold tracking-wide">
          {isMissed ? (
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" aria-hidden="true" />
          ) : (
            <BellRing className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
          )}
          <span>{isMissed ? 'MISSED APPOINTMENT' : 'UPCOMING APPOINTMENT'}</span>
        </div>
        <div className="flex items-center gap-2">
          {remainingCount > 0 && (
            <span className="text-xs font-medium opacity-80 tabular-nums">
              +{remainingCount} more
            </span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => onDismiss(active)}
            aria-label={`Dismiss alert for ${active.patientName}`}
            className="rounded-md p-1 opacity-70 hover:opacity-100 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="px-4 py-3.5 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-semibold text-slate-900 truncate">{active.patientName}</p>
          <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
            {active.patientId}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          {active.category}
          {active.phone && (
            <>
              <span aria-hidden="true"> · </span>
              <span className="font-mono tabular-nums">{active.phone}</span>
            </>
          )}
        </p>

        <div className="mt-3 space-y-1 border-t border-slate-100 pt-2.5 text-xs text-slate-700">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Doctor</span>
            <span className="font-medium text-slate-900">{active.doctorName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">{isMissed ? 'Scheduled' : 'Appointment'}</span>
            <span className="font-medium text-slate-900 tabular-nums">
              {formatDateFriendly(active.scheduledDate, todayDateStr)}, {formatTime12h(active.scheduledTime)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Status</span>
            <span className={`font-semibold ${isMissed ? 'text-red-600' : 'text-amber-700'}`}>
              {isMissed ? 'Missed' : 'Upcoming'}
            </span>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onViewPatient(active.patientId)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <User className="h-3.5 w-3.5" />
            View Patient
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onMarkCompleted(active)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#173782] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
          >
            <Check className="h-3.5 w-3.5" />
            Mark Completed
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onReschedule(active)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            Reschedule
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onDismiss(active)}
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
};
