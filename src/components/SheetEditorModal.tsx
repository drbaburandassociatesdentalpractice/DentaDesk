import React, { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  Plus,
  Trash2,
  Save,
  Table2,
  AlertCircle,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import type {
  Appointment,
  AppointmentStatus,
  Doctor,
  Family,
  Patient,
  PatientCategory,
  PatientStatus,
  UserRole,
} from '../types';
import { formatAgeFromDob, generateNextPatientId } from '../utils/patientLogic';
import { generateNextAppointmentId, generateNextDoctorId } from '../utils/appointmentLogic';

export type EditableSheetTab = 'PATIENTS' | 'DOCTORS' | 'APPOINTMENTS';

interface SheetEditorModalProps {
  open: boolean;
  initialTab?: EditableSheetTab;
  spreadsheetId: string;
  spreadsheetName: string;
  patients: Patient[];
  doctors: Doctor[];
  appointments: Appointment[];
  families: Family[];
  userRole: UserRole;
  onClose: () => void;
  onSaveTab: (tabName: EditableSheetTab, rows: any[]) => Promise<void>;
}

const APPT_STATUSES: AppointmentStatus[] = [
  'Upcoming',
  'Completed',
  'Missed',
  'Cancelled',
  'Rescheduled',
];

export const SheetEditorModal: React.FC<SheetEditorModalProps> = ({
  open,
  initialTab = 'PATIENTS',
  spreadsheetId,
  spreadsheetName,
  patients,
  doctors,
  appointments,
  families,
  userRole,
  onClose,
  onSaveTab,
}) => {
  const [activeTab, setActiveTab] = useState<EditableSheetTab>(initialTab);
  const [patientRows, setPatientRows] = useState<Patient[]>([]);
  const [doctorRows, setDoctorRows] = useState<Doctor[]>([]);
  const [appointmentRows, setAppointmentRows] = useState<Appointment[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setPatientRows(patients.map((p) => ({ ...p })));
      setDoctorRows(doctors.map((d) => ({ ...d })));
      setAppointmentRows(appointments.map((a) => ({ ...a })));
      setDirty(false);
      setError(null);
      setSavedNotice(null);
    }
  }, [open, initialTab, patients, doctors, appointments]);

  if (!open) return null;

  const canEditCurrentTab =
    activeTab === 'DOCTORS'
      ? userRole === 'Administrator'
      : userRole === 'Administrator' || userRole === 'Reception';

  const sheetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;

  const updatePatientCell = (idx: number, field: keyof Patient, value: string) => {
    setDirty(true);
    setSavedNotice(null);
    setPatientRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const updateDoctorCell = (idx: number, field: keyof Doctor, value: string) => {
    setDirty(true);
    setSavedNotice(null);
    setDoctorRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const updateAppointmentCell = (idx: number, field: keyof Appointment, value: string) => {
    setDirty(true);
    setSavedNotice(null);
    setAppointmentRows((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              [field]:
                field === 'durationMinutes' ? Math.max(5, parseInt(value, 10) || 30) : value,
            }
          : row
      )
    );
  };

  const handleAddRow = () => {
    setDirty(true);
    setSavedNotice(null);
    const today = new Date().toISOString().slice(0, 10);
    if (activeTab === 'PATIENTS') {
      const nextId = generateNextPatientId(patientRows.map((r) => r.patientId));
      setPatientRows((prev) => [
        ...prev,
        {
          patientId: nextId,
          familyId: '',
          patientName: '',
          category: 'General',
          phone1: '',
          phone2: '',
          phone3: '',
          additionalPhones: '',
          emailAddress: '',
          dob: '',
          address: '',
          status: 'Active',
          addedDate: today,
          updatedDate: today,
        },
      ]);
    } else if (activeTab === 'DOCTORS') {
      const nextId = generateNextDoctorId(doctorRows.map((r) => r.doctorId));
      setDoctorRows((prev) => [
        ...prev,
        {
          doctorId: nextId,
          doctorName: '',
          status: 'Active',
          addedDate: today,
        },
      ]);
    } else {
      const nextId = generateNextAppointmentId(appointmentRows.map((r) => r.appointmentId));
      setAppointmentRows((prev) => [
        ...prev,
        {
          appointmentId: nextId,
          patientId: '',
          patientName: '',
          doctorId: '',
          doctorName: '',
          date: today,
          time: '10:00',
          durationMinutes: 30,
          status: 'Upcoming',
          notes: '',
          createdDate: new Date().toISOString(),
          updatedDate: new Date().toISOString(),
          calendarEventId: '',
          originalAppointmentId: '',
          reminder24hSent: false,
          reminder1hSent: false,
          missedAlertSent: false,
        },
      ]);
    }
  };

  const handleDeleteRow = (idx: number) => {
    setDirty(true);
    setSavedNotice(null);
    if (activeTab === 'PATIENTS') {
      setPatientRows((prev) => prev.filter((_, i) => i !== idx));
    } else if (activeTab === 'DOCTORS') {
      setDoctorRows((prev) => prev.filter((_, i) => i !== idx));
    } else {
      setAppointmentRows((prev) => prev.filter((_, i) => i !== idx));
    }
  };

  const handleSave = async () => {
    setError(null);
    setSavedNotice(null);
    const rows =
      activeTab === 'PATIENTS'
        ? patientRows
        : activeTab === 'DOCTORS'
          ? doctorRows
          : appointmentRows;

    setSaving(true);
    try {
      await onSaveTab(activeTab, rows);
      setDirty(false);
      setSavedNotice(`Saved ${rows.length} row(s) directly to Google Sheets (${activeTab}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save sheet changes.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-[1280px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Table2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">
                Google Sheet Editor
              </h2>
              <p className="truncate text-xs text-slate-500">
                {spreadsheetName} · Edit rows directly and sync to Google Sheets
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={sheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in Google Sheets
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="Close sheet editor"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tab Bar + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-2.5">
          <div className="flex items-center gap-1">
            {(['PATIENTS', 'DOCTORS', 'APPOINTMENTS'] as EditableSheetTab[]).map((tab) => {
              const count =
                tab === 'PATIENTS'
                  ? patientRows.length
                  : tab === 'DOCTORS'
                    ? doctorRows.length
                    : appointmentRows.length;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab);
                    setError(null);
                    setSavedNotice(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === tab
                      ? 'bg-white text-[#173782] shadow-xs border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}{' '}
                  <span className="ml-1 font-mono text-[11px] text-slate-400">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {dirty && (
              <span className="text-xs font-semibold text-amber-700">Unsaved changes</span>
            )}
            {canEditCurrentTab && (
              <>
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Row
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#173782] px-3.5 text-xs font-semibold text-white hover:bg-[#102963] disabled:opacity-60 cursor-pointer"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Save to Sheet
                </button>
              </>
            )}
          </div>
        </div>

        {(error || savedNotice || !canEditCurrentTab) && (
          <div className="space-y-2 border-b border-slate-100 px-5 py-2.5 bg-white">
            {error && (
              <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            {savedNotice && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{savedNotice}</span>
              </div>
            )}
            {!canEditCurrentTab && (
              <p className="text-xs text-slate-500">
                Read-only view for your role ({userRole}).
              </p>
            )}
          </div>
        )}

        {/* Spreadsheet Grid */}
        <div className="flex-1 overflow-auto bg-white">
          {activeTab === 'PATIENTS' && (
            <table className="w-full min-w-[1680px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-10">#</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Patient ID</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 min-w-[165px]">
                    Patient Name
                  </th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-24">Category</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-24">Status</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Phone 1</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Phone 2</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Phone 3</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-32">
                    Other Phone Number
                  </th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 min-w-[170px]">
                    Email Address
                  </th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Added Date</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Updated Date</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 min-w-[180px]">
                    Address
                  </th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-36">DOB</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-20">Age</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-32">Family ID</th>
                  {canEditCurrentTab && (
                    <th className="border-b border-slate-200 px-2 py-2 w-12 text-center">Del</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {patientRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-blue-50/30">
                    <td className="border-b border-r border-slate-100 px-2.5 py-1.5 text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.patientId}
                        onChange={(e) => updatePatientCell(idx, 'patientId', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-900 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.patientName}
                        onChange={(e) => updatePatientCell(idx, 'patientName', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-medium text-xs text-slate-900 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <select
                        disabled={!canEditCurrentTab}
                        value={row.category}
                        onChange={(e) =>
                          updatePatientCell(idx, 'category', e.target.value as PatientCategory)
                        }
                        className="w-full bg-transparent px-2 py-2 text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      >
                        <option value="Ortho">Ortho</option>
                        <option value="General">General</option>
                        <option value="Aligner">Aligner</option>
                      </select>
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <select
                        disabled={!canEditCurrentTab}
                        value={row.status}
                        onChange={(e) =>
                          updatePatientCell(idx, 'status', e.target.value as PatientStatus)
                        }
                        className="w-full bg-transparent px-2 py-2 text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.phone1}
                        onChange={(e) => updatePatientCell(idx, 'phone1', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.phone2}
                        onChange={(e) => updatePatientCell(idx, 'phone2', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.phone3}
                        onChange={(e) => updatePatientCell(idx, 'phone3', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.additionalPhones}
                        onChange={(e) => updatePatientCell(idx, 'additionalPhones', e.target.value)}
                        placeholder="—"
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        type="email"
                        value={row.emailAddress || ''}
                        onChange={(e) => updatePatientCell(idx, 'emailAddress', e.target.value)}
                        placeholder="—"
                        className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.addedDate}
                        onChange={(e) => updatePatientCell(idx, 'addedDate', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-600 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.updatedDate}
                        onChange={(e) => updatePatientCell(idx, 'updatedDate', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-600 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.address || ''}
                        onChange={(e) => updatePatientCell(idx, 'address', e.target.value)}
                        placeholder="—"
                        className="w-full bg-transparent px-2.5 py-2 text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        type="date"
                        value={row.dob || ''}
                        onChange={(e) => updatePatientCell(idx, 'dob', e.target.value)}
                        className="w-full bg-transparent px-2 py-2 font-mono text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 px-2.5 py-2 text-xs font-semibold tabular-nums text-slate-600 whitespace-nowrap bg-slate-50/50">
                      {row.dob ? formatAgeFromDob(row.dob) || '—' : '—'}
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <select
                        disabled={!canEditCurrentTab}
                        value={row.familyId || ''}
                        onChange={(e) => updatePatientCell(idx, 'familyId', e.target.value)}
                        className="w-full bg-transparent px-2 py-2 text-xs text-slate-800 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      >
                        <option value="">None</option>
                        {families.map((f) => (
                          <option key={f.familyId} value={f.familyId}>
                            {f.familyName} ({f.familyId})
                          </option>
                        ))}
                      </select>
                    </td>
                    {canEditCurrentTab && (
                      <td className="border-b border-slate-100 px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(idx)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Remove row"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === 'DOCTORS' && (
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-10">#</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-32">Doctor ID</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2">Doctor Name</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Status</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-32">Added Date</th>
                  {canEditCurrentTab && (
                    <th className="border-b border-slate-200 px-2 py-2 w-12 text-center">Del</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {doctorRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-blue-50/30">
                    <td className="border-b border-r border-slate-100 px-2.5 py-1.5 text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.doctorId}
                        onChange={(e) => updateDoctorCell(idx, 'doctorId', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.doctorName}
                        onChange={(e) => updateDoctorCell(idx, 'doctorName', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-medium text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <select
                        disabled={!canEditCurrentTab}
                        value={row.status}
                        onChange={(e) => updateDoctorCell(idx, 'status', e.target.value)}
                        className="w-full bg-transparent px-2 py-2 text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      >
                        <option value="Active">Active</option>
                        <option value="Inactive">Inactive</option>
                      </select>
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.addedDate}
                        onChange={(e) => updateDoctorCell(idx, 'addedDate', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs text-slate-600 focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    {canEditCurrentTab && (
                      <td className="border-b border-slate-100 px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(idx)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeTab === 'APPOINTMENTS' && (
            <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-10">#</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-24">Appt ID</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-24">Patient ID</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 min-w-[130px]">
                    Patient
                  </th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 min-w-[130px]">
                    Doctor
                  </th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Date</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-20">Time</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 w-28">Status</th>
                  <th className="border-b border-r border-slate-200 px-2.5 py-2 min-w-[160px]">
                    Notes
                  </th>
                  {canEditCurrentTab && (
                    <th className="border-b border-slate-200 px-2 py-2 w-12 text-center">Del</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {appointmentRows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-blue-50/30">
                    <td className="border-b border-r border-slate-100 px-2.5 py-1.5 text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.appointmentId}
                        onChange={(e) =>
                          updateAppointmentCell(idx, 'appointmentId', e.target.value)
                        }
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.patientId}
                        onChange={(e) => updateAppointmentCell(idx, 'patientId', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.patientName}
                        onChange={(e) => updateAppointmentCell(idx, 'patientName', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.doctorName}
                        onChange={(e) => updateAppointmentCell(idx, 'doctorName', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.date}
                        onChange={(e) => updateAppointmentCell(idx, 'date', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.time}
                        onChange={(e) => updateAppointmentCell(idx, 'time', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 font-mono text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <select
                        disabled={!canEditCurrentTab}
                        value={row.status}
                        onChange={(e) => updateAppointmentCell(idx, 'status', e.target.value)}
                        className="w-full bg-transparent px-2 py-2 text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      >
                        {APPT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="border-b border-r border-slate-100 p-0">
                      <input
                        disabled={!canEditCurrentTab}
                        value={row.notes}
                        onChange={(e) => updateAppointmentCell(idx, 'notes', e.target.value)}
                        className="w-full bg-transparent px-2.5 py-2 text-xs focus:bg-blue-50 focus:outline-none disabled:opacity-70"
                      />
                    </td>
                    {canEditCurrentTab && (
                      <td className="border-b border-slate-100 px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(idx)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
