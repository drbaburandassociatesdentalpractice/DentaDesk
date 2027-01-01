import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  FileText,
  Info,
  RotateCcw,
  Search,
  Stethoscope,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import type { TrashItemType, TrashRecord, UserRole } from '../types';

interface TrashPageProps {
  trash: TrashRecord[];
  userRole: UserRole;
  busy: boolean;
  onRestoreItem: (item: TrashRecord) => Promise<void>;
  onRequestPermanentDelete: (item: TrashRecord) => void;
  onRequestEmptyTrash: () => void;
}

type TrashFilterTab = 'all' | TrashItemType;

const TYPE_META: Record<
  TrashItemType,
  { label: string; plural: string; icon: React.ComponentType<{ className?: string }>; badgeClass: string }
> = {
  patient: {
    label: 'Patient',
    plural: 'Patients',
    icon: UserRound,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  doctor: {
    label: 'Doctor',
    plural: 'Doctors',
    icon: Stethoscope,
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  appointment: {
    label: 'Appointment',
    plural: 'Appointments',
    icon: CalendarDays,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  note: {
    label: 'Note',
    plural: 'Notes',
    icon: FileText,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  family: {
    label: 'Family',
    plural: 'Families',
    icon: Users,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

function formatDeletedTime(iso: string): string {
  if (!iso) return 'Unknown time';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const TrashPage: React.FC<TrashPageProps> = ({
  trash,
  userRole,
  busy,
  onRestoreItem,
  onRequestPermanentDelete,
  onRequestEmptyTrash,
}) => {
  const isAdmin = userRole === 'Administrator';
  const canRestore = userRole === 'Administrator' || userRole === 'Reception';
  const [tab, setTab] = useState<TrashFilterTab>('all');
  const [search, setSearch] = useState('');

  const counts = useMemo(() => {
    const map: Record<TrashFilterTab, number> = {
      all: trash.length,
      patient: 0,
      doctor: 0,
      appointment: 0,
      note: 0,
      family: 0,
    };
    for (const item of trash) {
      if (item.itemType in map) {
        map[item.itemType] += 1;
      }
    }
    return map;
  }, [trash]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...trash]
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
      .filter((item) => {
        if (tab !== 'all' && item.itemType !== tab) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          item.originalId.toLowerCase().includes(q) ||
          item.deletedBy.toLowerCase().includes(q)
        );
      });
  }, [trash, tab, search]);

  const tabs: Array<{ id: TrashFilterTab; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'patient', label: 'Patients' },
    { id: 'doctor', label: 'Doctors' },
    { id: 'appointment', label: 'Appointments' },
    { id: 'note', label: 'Notes' },
    { id: 'family', label: 'Families' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Trash &amp; Restore</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Deleted records stay safely here so you can restore them anytime before permanently deleting.
          </p>
        </div>

        {isAdmin && trash.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onRequestEmptyTrash}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            Empty Trash
          </button>
        )}
      </div>

      {/* Info Notice */}
      <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#173782]" />
        <p>
          Restoring a deleted patient also brings back any linked appointments, reminders, and notes that were archived with them. Permanently deleting an item removes it from your <code className="font-mono text-slate-800">TRASH</code> sheet tab and cannot be undone.
        </p>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 max-w-full overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-white text-[#173782] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
              {counts[t.id] > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    tab === t.id ? 'bg-[#eef2fa] text-[#173782]' : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {counts[t.id]}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search deleted items..."
            aria-label="Search deleted items"
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900"
          />
        </div>
      </div>

      {/* List */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {trash.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
              <Trash2 className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-slate-900">Trash is empty</h2>
            <p className="mt-1 text-sm text-slate-500">
              Anything you delete from Patients, Doctors, Appointments, Notes, or Families will appear here for easy recovery.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No deleted items match this filter.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((item) => {
              const meta = TYPE_META[item.itemType] || TYPE_META.note;
              const Icon = meta.icon;
              return (
                <li
                  key={item.trashId}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50/60"
                >
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.badgeClass}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {item.title}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {item.originalId}
                        </span>
                      </div>
                      {item.summary && (
                        <p className="mt-0.5 text-xs text-slate-600 break-words">
                          {item.summary}
                        </p>
                      )}
                      <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                        Deleted {formatDeletedTime(item.deletedAt)}
                        {item.deletedBy ? ` · by ${item.deletedBy}` : ''}
                      </p>
                    </div>
                  </div>

                  {canRestore && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onRestoreItem(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRequestPermanentDelete(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Permanently
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
