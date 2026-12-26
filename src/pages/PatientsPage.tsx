import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  Edit2,
  Eye,
  Search,
  Upload,
  UserPlus,
} from 'lucide-react';
import type { Patient, PatientCategory, PatientStatus, UserRole } from '../types';
import {
  buildPatientsBackupCsv,
  matchesPatientSearch,
} from '../utils/patientLogic';
import { CategoryLabel, PatientStatusLabel } from '../components/StatusLabels';

interface PatientsPageProps {
  patients: Patient[];
  userRole: UserRole;
  onAddPatient: () => void;
  onImportPatients: () => void;
  onEditPatient: (patient: Patient) => void;
  onViewPatient: (patientId: string) => void;
  onToggleStatus: (patient: Patient) => void;
}

type SortKey = 'patientId' | 'patientName' | 'category' | 'status';

export const PatientsPage: React.FC<PatientsPageProps> = ({
  patients,
  userRole,
  onAddPatient,
  onImportPatients,
  onEditPatient,
  onViewPatient,
  onToggleStatus,
}) => {
  const canManage = userRole === 'Administrator' || userRole === 'Reception';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | PatientCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | PatientStatus>('All');
  const [sortKey, setSortKey] = useState<SortKey>('patientId');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const filtered = useMemo(() => {
    const list = patients.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (search && !matchesPatientSearch(p, search)) return false;
      return true;
    });
    list.sort((a, b) => {
      const cmp = String(a[sortKey]).localeCompare(String(b[sortKey]), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [patients, categoryFilter, statusFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleExportCsv = () => {
    const csv = buildPatientsBackupCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dentadesk-patients-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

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
            placeholder="Search by Patient ID, name, or any phone number..."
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
      </div>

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
                {pageRows.map((p) => (
                  <tr key={p.patientId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {p.patientId}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewPatient(p.patientId)}
                        className="hover:text-[#173782] hover:underline text-left"
                      >
                        {p.patientName}
                      </button>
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
                    <td className="px-4 py-3 whitespace-nowrap">
                      <PatientStatusLabel status={p.status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-medium">
                        <button
                          type="button"
                          onClick={() => onViewPatient(p.patientId)}
                          className="inline-flex items-center gap-1 text-[#173782] hover:underline"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => onEditPatient(p)}
                              className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 hover:underline"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleStatus(p)}
                              className="text-slate-500 hover:text-slate-800 hover:underline"
                            >
                              {p.status === 'Active' ? 'Set Inactive' : 'Set Active'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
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
