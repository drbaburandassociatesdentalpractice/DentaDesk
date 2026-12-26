import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import type { NotificationRecord } from '../types';
import { formatDateFriendly, formatTime12h, getLocalDateString } from '../utils/appointmentLogic';

interface NotificationsPageProps {
  notifications: NotificationRecord[];
  timeZone: string;
  checkingAlerts: boolean;
  onCheckAlertsNow: () => void;
  onMarkRead: (n: NotificationRecord) => void;
  onMarkAllRead: () => void;
  onDismiss: (n: NotificationRecord) => void;
  onViewPatient: (patientId: string) => void;
  onMarkCompleted: (n: NotificationRecord) => void;
  onReschedule: (n: NotificationRecord) => void;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  notifications,
  timeZone,
  checkingAlerts,
  onCheckAlertsNow,
  onMarkRead,
  onMarkAllRead,
  onDismiss,
  onViewPatient,
  onMarkCompleted,
  onReschedule,
}) => {
  const todayStr = getLocalDateString(new Date(), timeZone);
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'missed'>('all');

  const filtered = useMemo(() => {
    return [...notifications]
      .filter((n) => {
        if (filter === 'missed') return n.type === 'missed';
        if (filter === 'upcoming') return n.type !== 'missed';
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [notifications, filter]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Notifications</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Persistent alerts stored in Google Sheets · {unreadCount} unread
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={checkingAlerts}
            onClick={onCheckAlertsNow}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${checkingAlerts ? 'animate-spin' : ''}`} />
            Check Alerts Now
          </button>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" />
            Mark All Read
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {(
          [
            ['all', 'All Notifications'],
            ['upcoming', 'Upcoming'],
            ['missed', 'Missed'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold ${
              filter === k ? 'bg-white text-[#173782] shadow-sm' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Bell className="mx-auto h-8 w-8 text-slate-300" aria-hidden="true" />
            <p className="mt-2 text-sm text-slate-500">
              No notifications in this view. Upcoming reminders and missed appointment alerts will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((n) => {
              const isMissed = n.type === 'missed';
              return (
                <li
                  key={n.notificationId}
                  className={`px-5 py-4 transition-colors ${
                    !n.read ? (isMissed ? 'bg-red-50/40' : 'bg-amber-50/30') : 'bg-white'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            isMissed ? 'text-red-600' : 'text-amber-700'
                          }`}
                        >
                          {isMissed
                            ? 'Missed Appointment'
                            : n.type === 'upcoming_15m'
                            ? 'Upcoming (15 min)'
                            : n.type === 'upcoming_1h'
                            ? 'Upcoming (1 hour)'
                            : 'Upcoming (24 hours)'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-500">{n.read ? 'Read' : 'Unread'}</span>
                        {n.dismissed && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-400">Dismissed from popup</span>
                          </>
                        )}
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-500 tabular-nums">
                          {new Date(n.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm font-semibold text-slate-900">
                        {n.patientName}{' '}
                        <span className="font-mono text-xs font-normal text-slate-500">
                          {n.patientId} · {n.category}
                          {n.phone ? ` · ${n.phone}` : ''}
                        </span>
                      </p>
                      <p className="mt-0.5 text-sm text-slate-600">
                        {n.doctorName} · {formatDateFriendly(n.scheduledDate, todayStr)} at{' '}
                        {formatTime12h(n.scheduledTime)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => onViewPatient(n.patientId)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
                      >
                        View Patient
                      </button>
                      <button
                        type="button"
                        onClick={() => onMarkCompleted(n)}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-emerald-700 hover:bg-emerald-100"
                      >
                        Mark Completed
                      </button>
                      <button
                        type="button"
                        onClick={() => onReschedule(n)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 hover:bg-slate-50"
                      >
                        Reschedule
                      </button>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(n)}
                          className="text-[#173782] hover:underline px-1.5"
                        >
                          Mark read
                        </button>
                      )}
                      {!n.dismissed && (
                        <button
                          type="button"
                          onClick={() => onDismiss(n)}
                          className="text-slate-500 hover:text-slate-800 hover:underline px-1.5"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
