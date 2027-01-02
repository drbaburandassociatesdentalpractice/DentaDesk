import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Download,
  Edit2,
  FileSpreadsheet,
  Power,
  Search,
  Table2,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  Appointment,
  Family,
  Patient,
  PatientCategory,
  PatientStatus,
  UserRole,
  VisitInactivityFilter,
} from '../types';
import {
  buildPatientsBackupCsv,
  buildPatientsExportMatrix,
  comparePatientIds,
  findMissingPatientIds,
  formatAgeFromDob,
  matchesPatientSearch,
} from '../utils/patientLogic';
import {
  formatDateFriendly,
  formatDaysAgo,
  getDaysSinceLastVisit,
  getLastCompletedVisitDate,
  getLocalDateString,
  matchesVisitInactivityFilter,
} from '../utils/appointmentLogic';
import { getCategoryColor } from '../utils/colorUtils';
import { CategoryLabel, PatientStatusLabel } from '../components/StatusLabels';
import { RowActionsMenu, type RowActionItem } from '../components/RowActionsMenu';

interface PatientsPageProps {
  patients: Patient[];
  appointments: Appointment[];
  families: Family[];
  timeZone: string;
  userRole: UserRole;
  initialCategory?: 'All' | PatientCategory;
  initialStatus?: 'All' | PatientStatus;
  initialInactivity?: VisitInactivityFilter;
  filterNonce?: number;
  onAddPatient: () => void;
  onImportPatients: () => void;
  onOpenSheetEditor: () => void;
  onOpenFamily: (familyId: string) => void;
  onEditPatient: (patient: Patient) => void;
  onViewPatient: (patientId: string) => void;
  onToggleStatus: (patient: Patient) => void;
  onDeletePatient: (patient: Patient) => void;
}

type SortKey = 'patientId' | 'patientName' | 'category' | 'status' | 'lastVisit';

export const PatientsPage: React.FC<PatientsPageProps> = ({
  patients,
  appointments,
  families,
  timeZone,
  userRole,
  initialCategory = 'All',
  initialStatus = 'All',
  initialInactivity = 'all',
  filterNonce = 0,
  onAddPatient,
  onImportPatients,
  onOpenSheetEditor,
  onOpenFamily,
  onEditPatient,
  onViewPatient,
  onToggleStatus,
  onDeletePatient,
}) => {
  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const todayStr = getLocalDateString(new Date(), timeZone);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | PatientCategory>(initialCategory);
  const [statusFilter, setStatusFilter] = useState<'All' | PatientStatus>(initialStatus);
  const [inactivityFilter, setInactivityFilter] =
    useState<VisitInactivityFilter>(initialInactivity);
  const [sortKey, setSortKey] = useState<SortKey>('patientId');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [showMissingIdsList, setShowMissingIdsList] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 50;

  useEffect(() => {
    setCategoryFilter(initialCategory);
    setStatusFilter(initialStatus);
    setInactivityFilter(initialInactivity);
    setPage(1);
  }, [initialCategory, initialStatus, initialInactivity, filterNonce]);

  const lastVisitInfo = useMemo(() => {
    const map = new Map<string, { date: string | null; daysAgo: number | null }>();
    for (const p of patients) {
      map.set(p.patientId, {
        date: getLastCompletedVisitDate(appointments, p.patientId),
        daysAgo: getDaysSinceLastVisit(appointments, p.patientId, todayStr),
      });
    }
    return map;
  }, [patients, appointments, todayStr]);

  const familiesById = useMemo(() => {
    const map = new Map<string, Family>();
    for (const f of families) {
      map.set(f.familyId.trim().toUpperCase(), f);
    }
    return map;
  }, [families]);

  const familyMemberCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of patients) {
      if (!p.familyId) continue;
      const key = p.familyId.trim().toUpperCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [patients]);

  const categoryCounts = useMemo(() => {
    let ortho = 0;
    let general = 0;
    let aligner = 0;
    for (const p of patients) {
      if (p.category === 'Ortho') ortho += 1;
      else if (p.category === 'Aligner') aligner += 1;
      else general += 1;
    }
    return { ortho, general, aligner };
  }, [patients]);

  const missingIds = useMemo(
    () => findMissingPatientIds(patients.map((p) => p.patientId)),
    [patients]
  );

  const filtered = useMemo(() => {
    const list = patients.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      const info = lastVisitInfo.get(p.patientId);
      if (!matchesVisitInactivityFilter(info?.daysAgo ?? null, inactivityFilter)) return false;
      const familyName = p.familyId
        ? familiesById.get(p.familyId.trim().toUpperCase())?.familyName
        : undefined;
      if (search && !matchesPatientSearch(p, search, familyName)) return false;
      return true;
    });
    list.sort((a, b) => {
      if (sortKey === 'patientId') {
        const cmp = comparePatientIds(a.patientId, b.patientId);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortKey === 'lastVisit') {
        const da = lastVisitInfo.get(a.patientId)?.daysAgo ?? Number.MAX_SAFE_INTEGER;
        const db = lastVisitInfo.get(b.patientId)?.daysAgo ?? Number.MAX_SAFE_INTEGER;
        return sortDir === 'asc' ? da - db : db - da;
      }
      const cmp = String(a[sortKey]).localeCompare(String(b[sortKey]), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [patients, categoryFilter, statusFilter, inactivityFilter, search, sortKey, sortDir, lastVisitInfo, familiesById]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir(key === 'patientId' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const handleExportCsv = () => {
    const familyNames = new Map<string, string>();
    for (const [id, fam] of familiesById.entries()) {
      familyNames.set(id, fam.familyName);
    }
    const csv = buildPatientsBackupCsv(filtered, familyNames);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dentadesk-patients-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    const familyNames = new Map<string, string>();
    for (const [id, fam] of familiesById.entries()) {
      familyNames.set(id, fam.familyName);
    }
    const matrix = buildPatientsExportMatrix(filtered, familyNames, true);
    const ws = XLSX.utils.aoa_to_sheet(matrix);
    // Keep phone columns (E:H) formatted as text to preserve leading zeros
    for (let r = 1; r < matrix.length; r++) {
      for (const c of [4, 5, 6, 7]) {
        const ref = XLSX.utils.encode_cell({ r, c });
        if (ws[ref]) {
          ws[ref].t = 's';
          ws[ref].z = '@';
        }
      }
    }
    ws['!cols'] = [
      { wch: 12 },
      { wch: 24 },
      { wch: 11 },
      { wch: 10 },
      { wch: 15 },
      { wch: 15 },
      { wch: 15 },
      { wch: 18 },
      { wch: 26 },
      { wch: 13 },
      { wch: 13 },
      { wch: 30 },
      { wch: 13 },
      { wch: 12 },
      { wch: 10 },
      { wch: 18 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PATIENTS');
    XLSX.writeFile(wb, `dentadesk-patients-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const hasActiveFilters =
    categoryFilter !== 'All' ||
    statusFilter !== 'All' ||
    inactivityFilter !== 'all' ||
    search.trim() !== '';

  const orthoTheme = getCategoryColor('Ortho');
  const generalTheme = getCategoryColor('General');
  const alignerTheme = getCategoryColor('Aligner');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Patients</h1>
          <p className="mt-0.5 text-sm text-slate-500 tabular-nums">
            {filtered.length} of {patients.length} patient record(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canManage && (
            <button
              type="button"
              onClick={onOpenSheetEditor}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Table2 className="h-4 w-4 text-[#173782]" />
              Edit Sheet
            </button>
          )}
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
            Export Excel
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={onImportPatients}
                className="inline-flex items-center gap-2 rounded-lg border border-[#173782] bg-white px-4 py-2 text-sm font-semibold text-[#173782] hover:bg-[#eef2fa]"
              >
                <Upload className="h-4 w-4" />
                Import Patients
              </button>
              <button
                type="button"
                onClick={onAddPatient}
                className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
              >
                <UserPlus className="h-4 w-4" />
                Add Patient
              </button>
            </>
          )}
        </div>
      </div>

      {/* Category color bar legend / quick filter */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setCategoryFilter('All');
            setPage(1);
          }}
          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            categoryFilter === 'All'
              ? 'border-[#173782] bg-[#eef2fa] text-[#173782]'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          All ({patients.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setCategoryFilter('Ortho');
            setPage(1);
          }}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            categoryFilter === 'Ortho'
              ? `${orthoTheme.borderClass} ${orthoTheme.softBgClass} ${orthoTheme.textClass}`
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${orthoTheme.dotClass}`} />
          Ortho ({categoryCounts.ortho})
        </button>
        <button
          type="button"
          onClick={() => {
            setCategoryFilter('General');
            setPage(1);
          }}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            categoryFilter === 'General'
              ? `${generalTheme.borderClass} ${generalTheme.softBgClass} ${generalTheme.textClass}`
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${generalTheme.dotClass}`} />
          General ({categoryCounts.general})
        </button>
        <button
          type="button"
          onClick={() => {
            setCategoryFilter('Aligner');
            setPage(1);
          }}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
            categoryFilter === 'Aligner'
              ? `${alignerTheme.borderClass} ${alignerTheme.softBgClass} ${alignerTheme.textClass}`
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${alignerTheme.dotClass}`} />
          Aligner ({categoryCounts.aligner})
        </button>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategoryFilter('All');
              setStatusFilter('All');
              setInactivityFilter('all');
              setPage(1);
            }}
            className="ml-1 text-xs font-medium text-[#173782] hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by ID, name, phone, email, address, or family..."
            aria-label="Search patients"
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value as 'All' | PatientCategory);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          <option value="All">All Categories</option>
          <option value="Ortho">Ortho</option>
          <option value="General">General</option>
          <option value="Aligner">Aligner</option>
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'All' | PatientStatus);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          <option value="All">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
        </select>

        <select
          aria-label="Filter by last visit"
          value={inactivityFilter}
          onChange={(e) => {
            setInactivityFilter(e.target.value as VisitInactivityFilter);
            setPage(1);
          }}
          className={`rounded-lg border bg-white px-3 py-2 text-sm ${
            inactivityFilter !== 'all'
              ? 'border-amber-400 bg-amber-50 font-semibold text-amber-900'
              : 'border-slate-300 text-slate-800'
          }`}
        >
          <option value="all">Last Visit: Any</option>
          <option value="never">Never Visited</option>
          <option value="day">Not visited &gt; 1 Day</option>
          <option value="week">Not visited &gt; 1 Week (7d)</option>
          <option value="month">Not visited &gt; 1 Month (30d)</option>
          <option value="quarter">Not visited &gt; Quarterly (90d)</option>
          <option value="year">Not visited &gt; 1 Year (365d)</option>
        </select>

        <select
          aria-label="Sort patients"
          value={`${sortKey}:${sortDir}`}
          onChange={(e) => {
            const [nextKey, nextDir] = e.target.value.split(':') as [SortKey, 'asc' | 'desc'];
            setSortKey(nextKey);
            setSortDir(nextDir);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
        >
          <option value="patientId:desc">Sort: ID (Newest / High → Low)</option>
          <option value="patientId:asc">Sort: ID (Oldest / Low → High)</option>
          <option value="patientName:asc">Sort: Name (A → Z)</option>
          <option value="patientName:desc">Sort: Name (Z → A)</option>
          <option value="category:asc">Sort: Category (A → Z)</option>
          <option value="status:asc">Sort: Status (A → Z)</option>
          <option value="lastVisit:asc">Sort: Last Visit (Most Recent)</option>
          <option value="lastVisit:desc">Sort: Last Visit (Oldest / Never)</option>
        </select>
      </div>

      {/* Missing / Unavailable Patient IDs stats banner */}
      {missingIds.totalMissing > 0 && (
        <section
          aria-label="Missing Patient IDs"
          className="rounded-xl border border-amber-200 bg-amber-50/40 px-4 py-3.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-100 text-amber-800">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h2 className="text-sm font-semibold text-amber-900">
                    Missing IDs / Not Available
                  </h2>
                  <span className="font-mono text-xs font-bold tabular-nums text-amber-800">
                    {missingIds.totalMissing} missing number
                    {missingIds.totalMissing === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-amber-800">
                  No patient ID was created for these numbers. They stay missed automatically and new
                  IDs continue after{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {missingIds.prefix}
                    {missingIds.padWidth > 0
                      ? String(missingIds.maxNumber).padStart(missingIds.padWidth, '0')
                      : missingIds.maxNumber}
                  </span>
                  .
                </p>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(showMissingIdsList
                    ? missingIds.missingIds
                    : missingIds.missingRanges.slice(0, 16)
                  ).map((label) => (
                    <span
                      key={label}
                      className="rounded border border-amber-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-amber-900"
                    >
                      {label}
                    </span>
                  ))}
                  {!showMissingIdsList && missingIds.missingRanges.length > 16 && (
                    <span className="px-1 py-0.5 text-[11px] font-medium text-amber-800">
                      +{missingIds.missingRanges.length - 16} more range(s)
                    </span>
                  )}
                  {showMissingIdsList && missingIds.totalMissing > missingIds.missingIds.length && (
                    <span className="px-1 py-0.5 text-[11px] font-medium text-amber-800">
                      +{missingIds.totalMissing - missingIds.missingIds.length} more
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowMissingIdsList((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-50 cursor-pointer"
            >
              {showMissingIdsList ? (
                <>
                  Show ranges
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Show all IDs
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* Directory Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {patients.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <h2 className="text-base font-semibold text-slate-900">No patients in your spreadsheet yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Add your first patient manually or import an existing Excel, CSV, or Google Sheets patient list.
            </p>
            {canManage && (
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={onImportPatients}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#173782] px-4 py-2 text-sm font-semibold text-[#173782] hover:bg-[#eef2fa]"
                >
                  <Upload className="h-4 w-4" />
                  Import Patients
                </button>
                <button
                  type="button"
                  onClick={onAddPatient}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
                >
                  <UserPlus className="h-4 w-4" />
                  Add Patient
                </button>
              </div>
            )}
          </div>
        ) : pageRows.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            No patients match your search or filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('patientId')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      ID
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('patientName')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Name
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('category')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Category
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">DOB / Age</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('lastVisit')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Last Visit
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Status
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.map((p) => {
                  const catTheme = getCategoryColor(p.category);
                  const visit = lastVisitInfo.get(p.patientId);
                  const daysAgo = visit?.daysAgo ?? null;
                  const isOverdue = daysAgo === null || daysAgo >= 30;
                  return (
                    <tr key={p.patientId} className="hover:bg-slate-50/70">
                      <td
                        className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap border-l-4"
                        style={{ borderLeftColor: catTheme.hex }}
                      >
                        <div>{p.patientId}</div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onViewPatient(p.patientId)}
                          className="hover:text-[#173782] hover:underline text-left"
                        >
                          {p.patientName}
                        </button>
                        {p.familyId && familiesById.get(p.familyId.trim().toUpperCase()) && (() => {
                          const fam = familiesById.get(p.familyId.trim().toUpperCase())!;
                          const count = familyMemberCounts.get(p.familyId.trim().toUpperCase()) || 1;
                          return (
                            <div className="mt-0.5">
                              <button
                                type="button"
                                onClick={() => onOpenFamily(fam.familyId)}
                                className="inline-flex items-center gap-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
                              >
                                <Users className="h-3 w-3" />
                                {fam.familyName}
                                <span className="text-indigo-500 tabular-nums">({count})</span>
                              </button>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <CategoryLabel category={p.category} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{p.phone1 || '—'}</div>
                        {(p.phone2 || p.phone3) && (
                          <div className="text-slate-400">
                            {[p.phone2, p.phone3].filter(Boolean).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {p.dob ? (
                          <div>
                            <div className="font-medium text-slate-800">
                              {formatAgeFromDob(p.dob) || '—'}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">{p.dob}</div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap tabular-nums">
                        {visit?.date ? (
                          <div>
                            <div className="font-medium text-slate-800">
                              {formatDateFriendly(visit.date, todayStr)}
                            </div>
                            <div className={isOverdue ? 'text-amber-700 font-medium' : 'text-slate-500'}>
                              {formatDaysAgo(daysAgo)}
                            </div>
                          </div>
                        ) : (
                          <span className="font-medium text-amber-700">Never visited</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <PatientStatusLabel status={p.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {(() => {
                          const menuItems: RowActionItem[] = [];
                          if (canManage) {
                            menuItems.push(
                              {
                                label: 'Edit Patient',
                                icon: <Edit2 className="h-3.5 w-3.5" />,
                                onClick: () => onEditPatient(p),
                              },
                              {
                                label: p.status === 'Active' ? 'Set Inactive' : 'Set Active',
                                icon: <Power className="h-3.5 w-3.5" />,
                                onClick: () => onToggleStatus(p),
                              },
                              {
                                label: 'Move to Trash',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                danger: true,
                                dividerAbove: true,
                                onClick: () => onDeletePatient(p),
                              }
                            );
                          }
                          return (
                            <RowActionsMenu
                              ariaLabel={`Actions for ${p.patientName}`}
                              primaryAction={{
                                label: 'View',
                                onClick: () => onViewPatient(p.patientId),
                              }}
                              items={menuItems}
                            />
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
