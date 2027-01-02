import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type {
  DuplicateResolution,
  ImportColumnMapping,
  ImportFieldKey,
  Patient,
  PatientCategory,
  RawImportRow,
} from '../types';
import {
  autoMapImportHeaders,
  buildErrorReportCsv,
  buildPatientsTemplateMatrix,
  findMissingPatientIds,
  formatAgeFromDob,
  getUnmappedCategories,
  parseCsvText,
  summarizeImport,
  validateImportRows,
} from '../utils/patientLogic';
import { getCategoryColor } from '../utils/colorUtils';
import { clinicApi, type DriveSpreadsheetItem } from '../services/api';

interface BulkImportModalProps {
  open: boolean;
  spreadsheetId: string;
  existingPatients: Patient[];
  onClose: () => void;
  onImportComplete: (updatedPatients: Patient[], summaryText: string) => void;
}

const MAPPING_FIELDS: Array<{ key: ImportFieldKey; label: string; required?: boolean }> = [
  { key: 'patientId', label: 'Patient ID' },
  { key: 'patientName', label: 'Patient Name', required: true },
  { key: 'category', label: 'Category (Ortho / General / Aligner)', required: true },
  { key: 'status', label: 'Status (Active / Inactive)' },
  { key: 'phone1', label: 'Phone 1' },
  { key: 'phone2', label: 'Phone 2' },
  { key: 'phone3', label: 'Phone 3' },
  { key: 'additionalPhones', label: 'Other Phone Number' },
  { key: 'emailAddress', label: 'Email Address' },
  { key: 'addedDate', label: 'Added Date' },
  { key: 'updatedDate', label: 'Updated Date' },
  { key: 'address', label: 'Address' },
  { key: 'dob', label: 'DOB (Date of Birth)' },
];

export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  open,
  spreadsheetId,
  existingPatients,
  onClose,
  onImportComplete,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sourceName, setSourceName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<RawImportRow[]>([]);
  const [mapping, setMapping] = useState<ImportColumnMapping>({
    patientId: '',
    patientName: '',
    category: '',
    status: '',
    phone1: '',
    phone2: '',
    phone3: '',
    additionalPhones: '',
    emailAddress: '',
    addedDate: '',
    updatedDate: '',
    address: '',
    dob: '',
  });
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, PatientCategory>>({});
  const [duplicateResolution, setDuplicateResolution] = useState<DuplicateResolution>('skip');
  const [rowActionOverrides, setRowActionOverrides] = useState<
    Record<number, 'import' | 'update' | 'skip'>
  >({});
  const [showOnlyIssues, setShowOnlyIssues] = useState(false);

  // Google Sheets source picker
  const [showSheetsPicker, setShowSheetsPicker] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetItem[]>([]);
  const [selectedDriveId, setSelectedDriveId] = useState('');
  const [driveTabs, setDriveTabs] = useState<string[]>([]);
  const [selectedTab, setSelectedTab] = useState('');
  const [loadingSource, setLoadingSource] = useState(false);

  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<{
    importedCount: number;
    updatedCount: number;
    skippedCount: number;
  } | null>(null);

  const resetAll = () => {
    setStep(1);
    setSourceName('');
    setHeaders([]);
    setRawRows([]);
    setCategoryOverrides({});
    setDuplicateResolution('skip');
    setRowActionOverrides({});
    setShowOnlyIssues(false);
    setShowSheetsPicker(false);
    setSelectedDriveId('');
    setDriveTabs([]);
    setSelectedTab('');
    setError(null);
    setResultSummary(null);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const applyParsedData = (name: string, parsedHeaders: string[], parsedRows: RawImportRow[]) => {
    if (parsedHeaders.length === 0 || parsedRows.length === 0) {
      setError('No patient rows were found in the selected file or sheet.');
      return;
    }
    setSourceName(name);
    setHeaders(parsedHeaders);
    setRawRows(parsedRows);
    setMapping(autoMapImportHeaders(parsedHeaders));
    setCategoryOverrides({});
    setRowActionOverrides({});
    setError(null);
    setStep(2);
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    setLoadingSource(true);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
        const text = await file.text();
        const parsed = parseCsvText(text);
        applyParsedData(file.name, parsed.headers, parsed.rows);
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', raw: false, cellText: true, cellDates: false });
        const firstSheetName = wb.SheetNames[0];
        if (!firstSheetName) throw new Error('The Excel file has no worksheets.');
        const ws = wb.Sheets[firstSheetName];
        const matrix = XLSX.utils.sheet_to_json<string[]>(ws, {
          header: 1,
          raw: false,
          defval: '',
        });
        const nonEmpty = matrix.filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));
        if (nonEmpty.length < 2) throw new Error('No data rows found in the Excel file.');
        const parsedHeaders = nonEmpty[0].map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
        const parsedRows: RawImportRow[] = nonEmpty.slice(1).map((r, i) => {
          const obj: Record<string, string> = {};
          parsedHeaders.forEach((h, cIdx) => {
            obj[h] = r[cIdx] !== undefined && r[cIdx] !== null ? String(r[cIdx]) : '';
          });
          return { rowIndex: i + 2, raw: obj };
        });
        applyParsedData(`${file.name} (${firstSheetName})`, parsedHeaders, parsedRows);
      } else {
        throw new Error('Please upload an Excel (.xlsx) or CSV (.csv) file.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read file.');
    } finally {
      setLoadingSource(false);
    }
  };

  const openGoogleSheetsSource = async () => {
    setShowSheetsPicker(true);
    setError(null);
    setLoadingSource(true);
    try {
      const res = await clinicApi.listDriveSpreadsheets();
      setDriveFiles(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not list Google Spreadsheets.');
    } finally {
      setLoadingSource(false);
    }
  };

  const selectDriveSpreadsheet = async (fileId: string) => {
    setSelectedDriveId(fileId);
    setDriveTabs([]);
    setSelectedTab('');
    setLoadingSource(true);
    setError(null);
    try {
      const res = await clinicApi.getSpreadsheetTabs(fileId);
      setDriveTabs(res.tabs);
      if (res.tabs.length > 0) setSelectedTab(res.tabs[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load spreadsheet tabs.');
    } finally {
      setLoadingSource(false);
    }
  };

  const loadSelectedSheetTab = async () => {
    if (!selectedDriveId || !selectedTab) return;
    setLoadingSource(true);
    setError(null);
    try {
      const res = await clinicApi.readSpreadsheetTabValues(selectedDriveId, selectedTab);
      const nonEmpty = res.values.filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
      if (nonEmpty.length < 2) throw new Error('Selected sheet tab has no data rows.');
      const parsedHeaders = nonEmpty[0].map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
      const parsedRows: RawImportRow[] = nonEmpty.slice(1).map((r, i) => {
        const obj: Record<string, string> = {};
        parsedHeaders.forEach((h, cIdx) => {
          obj[h] = r[cIdx] !== undefined ? String(r[cIdx]) : '';
        });
        return { rowIndex: i + 2, raw: obj };
      });
      const fileTitle = driveFiles.find((f) => f.id === selectedDriveId)?.name || 'Google Sheet';
      applyParsedData(`${fileTitle} (${selectedTab})`, parsedHeaders, parsedRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sheet rows.');
    } finally {
      setLoadingSource(false);
    }
  };

  const unmappedCategories = useMemo(
    () => getUnmappedCategories(rawRows, mapping.category, categoryOverrides),
    [rawRows, mapping.category, categoryOverrides]
  );

  const validatedRows = useMemo(() => {
    if (step < 2) return [];
    return validateImportRows({
      rawRows,
      mapping,
      existingPatients,
      categoryOverrides,
      duplicateResolution,
      rowActionOverrides,
    });
  }, [step, rawRows, mapping, existingPatients, categoryOverrides, duplicateResolution, rowActionOverrides]);

  const summary = useMemo(() => summarizeImport(validatedRows), [validatedRows]);

  const missingIdSummary = useMemo(() => {
    if (step < 2) return null;
    const allIds = [
      ...existingPatients.map((p) => p.patientId),
      ...validatedRows.map((r) => r.resolvedPatientId).filter(Boolean),
    ];
    const result = findMissingPatientIds(allIds, { maxListedIds: 40, maxListedRanges: 20 });
    return result.totalMissing > 0 ? result : null;
  }, [step, existingPatients, validatedRows]);

  const downloadErrorReport = () => {
    const csv = buildErrorReportCsv(validatedRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'dentadesk-import-errors.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadExcelTemplate = () => {
    const today = new Date().toISOString().slice(0, 10);
    const matrix = buildPatientsTemplateMatrix(today);
    const ws = XLSX.utils.aoa_to_sheet(matrix);
    // Keep phone columns (E:H) formatted as text so Excel preserves leading zeros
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
      { wch: 12 },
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
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'PATIENTS');
    XLSX.writeFile(wb, 'DentaDesk-Patients-Template.xlsx');
  };

  const executeImport = async () => {
    const records = validatedRows
      .filter((r) => r.errors.length === 0 && r.category !== null && (r.action === 'import' || r.action === 'update'))
      .map((r) => ({
        patientId: r.resolvedPatientId,
        patientName: r.patientName,
        category: r.category as PatientCategory,
        phone1: r.phone1,
        phone2: r.phone2,
        phone3: r.phone3,
        additionalPhones: r.additionalPhones,
        emailAddress: r.emailAddress,
        dob: r.dob || undefined,
        address: r.address,
        addedDate: r.addedDate || undefined,
        updatedDate: r.updatedDate || undefined,
        status: r.status,
        action: r.action as 'import' | 'update',
      }));

    if (records.length === 0) {
      setError('There are no records marked to import or update.');
      return;
    }

    setImporting(true);
    setError(null);
    try {
      const res = await clinicApi.bulkImportPatients(spreadsheetId, records);
      setResultSummary({
        importedCount: res.importedCount,
        updatedCount: res.updatedCount,
        skippedCount: res.skippedCount + (validatedRows.length - records.length),
      });
      onImportComplete(
        res.patients,
        `Imported ${res.importedCount} new patient(s), updated ${res.updatedCount}, skipped ${
          res.skippedCount + (validatedRows.length - records.length)
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setImporting(false);
    }
  };

  if (!open) return null;

  const displayedRows = showOnlyIssues
    ? validatedRows.filter((r) => r.errors.length > 0 || r.isDuplicateId || r.warnings.length > 0)
    : validatedRows;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-import-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="bulk-import-title" className="text-lg font-semibold text-slate-900">
              Import Patients
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Step {step} of 3
              <span aria-hidden="true"> · </span>
              {step === 1
                ? 'Upload file or select Google Sheet'
                : step === 2
                ? 'Preview columns & map categories'
                : 'Validate, handle duplicates & confirm'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close import modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          {/* Success view */}
          {resultSummary ? (
            <div className="py-8 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h3 className="text-xl font-semibold text-slate-900">Import completed</h3>
              <p className="text-sm text-slate-600">
                Your patients have been permanently saved to Google Sheets with phone numbers stored as text.
              </p>
              <div className="mx-auto grid max-w-md grid-cols-3 gap-4 border-y border-slate-200 py-4 text-center">
                <div>
                  <p className="text-2xl font-bold text-[#173782] tabular-nums">{resultSummary.importedCount}</p>
                  <p className="text-xs text-slate-500">Added</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">{resultSummary.updatedCount}</p>
                  <p className="text-xs text-slate-500">Updated</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-500 tabular-nums">{resultSummary.skippedCount}</p>
                  <p className="text-xs text-slate-500">Skipped</p>
                </div>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                {validatedRows.some((r) => r.errors.length > 0) && (
                  <button
                    type="button"
                    onClick={downloadErrorReport}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Download Error Report
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
                >
                  Done
                </button>
              </div>
            </div>
          ) : step === 1 ? (
            /* STEP 1: Upload */
            <div className="space-y-6">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFileSelected(file);
                }}
                className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-12 text-center"
              >
                <Upload className="h-9 w-9 text-[#173782]" aria-hidden="true" />
                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  Upload Excel (.xlsx) or CSV (.csv)
                </h3>
                <p className="mt-1 max-w-md text-sm text-slate-600">
                  Drag and drop your patient spreadsheet here. Leading zeros in phone numbers and
                  existing Patient IDs are preserved as text.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileSelected(file);
                  }}
                />
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={loadingSource}
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg bg-[#173782] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
                  >
                    {loadingSource ? 'Reading...' : 'Select Excel or CSV File'}
                  </button>
                  <button
                    type="button"
                    disabled={loadingSource}
                    onClick={openGoogleSheetsSource}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-[#173782]" />
                    Select from Google Sheets
                  </button>
                  <button
                    type="button"
                    onClick={downloadExcelTemplate}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Download Excel Template
                  </button>
                </div>
              </div>

              {showSheetsPicker && (
                <div className="rounded-xl border border-slate-200 p-5 space-y-4">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Choose an existing Google Spreadsheet
                  </h4>
                  {loadingSource && driveFiles.length === 0 ? (
                    <p className="text-sm text-slate-500">Loading your spreadsheets...</p>
                  ) : driveFiles.length === 0 ? (
                    <p className="text-sm text-slate-500">No spreadsheets found in Google Drive.</p>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="drive-sheet-select" className="block text-xs font-medium text-slate-600">
                          Spreadsheet
                        </label>
                        <select
                          id="drive-sheet-select"
                          value={selectedDriveId}
                          onChange={(e) => selectDriveSpreadsheet(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                        >
                          <option value="">Choose a spreadsheet...</option>
                          {driveFiles.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor="drive-tab-select" className="block text-xs font-medium text-slate-600">
                          Worksheet tab
                        </label>
                        <select
                          id="drive-tab-select"
                          value={selectedTab}
                          disabled={driveTabs.length === 0}
                          onChange={(e) => setSelectedTab(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
                        >
                          {driveTabs.length === 0 && <option value="">Select spreadsheet first</option>}
                          {driveTabs.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                  {selectedDriveId && selectedTab && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={loadingSource}
                        onClick={loadSelectedSheetTab}
                        className="rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
                      >
                        {loadingSource ? 'Loading rows...' : 'Load Sheet Data'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="border-t border-slate-100 pt-4 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">Exact Excel / Sheet column order</p>
                <p className="mt-1">
                  Patient ID, Patient Name, Category (Ortho, General, or Aligner), Status, Phone 1,
                  Phone 2, Phone 3, Other Phone Number, Email Address, Added Date, Updated Date, and
                  Address.
                </p>
              </div>
            </div>
          ) : step === 2 ? (
            /* STEP 2: Preview & Column Mapping */
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="text-slate-700">
                  Source: <strong className="font-semibold text-slate-900">{sourceName}</strong>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">{rawRows.length} rows detected</span>
                </p>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="text-xs font-medium text-[#173782] hover:underline"
                >
                  Choose another file
                </button>
              </div>

              {/* Column mapping grid */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 border-y border-slate-200 py-4">
                {MAPPING_FIELDS.map((f) => (
                  <div key={f.key}>
                    <label
                      htmlFor={`map-${f.key}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      {f.label}
                      {f.required && <span className="text-red-500"> *</span>}
                    </label>
                    <select
                      id={`map-${f.key}`}
                      value={mapping[f.key]}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                    >
                      <option value="">Not mapped</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Unknown category mapper */}
              {unmappedCategories.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="w-full">
                      <h4 className="text-sm font-semibold text-amber-900">
                        Map unrecognized categories (Ortho, General, or Aligner)
                      </h4>
                      <p className="mt-0.5 text-xs text-amber-800">
                        Select how each value should map. Unmapped rows will be flagged during validation.
                      </p>
                      <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                        {unmappedCategories.map((val) => (
                          <div key={val} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-2 border border-amber-200">
                            <span className="truncate text-sm font-medium text-slate-900">
                              &ldquo;{val}&rdquo;
                            </span>
                            <select
                              aria-label={`Map category ${val}`}
                              value={categoryOverrides[val] || ''}
                              onChange={(e) => {
                                const next = e.target.value as PatientCategory | '';
                                setCategoryOverrides((prev) => {
                                  const copy = { ...prev };
                                  if (next) copy[val] = next;
                                  else delete copy[val];
                                  return copy;
                                });
                              }}
                              className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                            >
                              <option value="">Select...</option>
                              <option value="Ortho">Ortho</option>
                              <option value="General">General</option>
                              <option value="Aligner">Aligner</option>
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {missingIdSummary && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {missingIdSummary.totalMissing} missing ID number
                        {missingIdSummary.totalMissing === 1 ? '' : 's'} detected in sequence
                      </p>
                      <p className="mt-0.5 text-amber-800">
                        Not available / missed:{' '}
                        <span className="font-mono font-semibold">
                          {missingIdSummary.missingRanges.slice(0, 12).join(', ')}
                          {missingIdSummary.missingRanges.length > 12 ? ', ...' : ''}
                        </span>
                        . These numbers will stay missed — new patients will continue from{' '}
                        <span className="font-mono font-semibold">
                          {missingIdSummary.maxNumber + 1}
                        </span>
                        .
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Preview table (first 25 rows) */}
              <div>
                <h4 className="mb-2 text-sm font-semibold text-slate-900">
                  Preview (showing first {Math.min(25, validatedRows.length)} of {validatedRows.length} rows)
                </h4>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5">Row</th>
                        <th className="px-3 py-2.5">ID</th>
                        <th className="px-3 py-2.5">Name</th>
                        <th className="px-3 py-2.5">Category</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Phones</th>
                        <th className="px-3 py-2.5">DOB / Age</th>
                        <th className="px-3 py-2.5">Email</th>
                        <th className="px-3 py-2.5">Address</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {validatedRows.slice(0, 25).map((r) => (
                        <tr key={r.rowIndex} className="hover:bg-slate-50/60">
                          <td className="px-3 py-2 text-xs text-slate-500 tabular-nums">{r.rowIndex}</td>
                          <td className="px-3 py-2 font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                            {r.resolvedPatientId}
                            {r.idWasGenerated && <span className="ml-1 text-amber-600">(new)</span>}
                            {r.idWasPrefixed && !r.idWasGenerated && (
                              <span className="ml-1 text-[#173782]" title={`From "${r.originalPatientId}"`}>
                                (PAT)
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">{r.patientName || '—'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {r.category ? (
                              <span className={`${getCategoryColor(r.category).textClass} font-medium`}>
                                {r.category}
                              </span>
                            ) : (
                              <span className="text-red-600 font-medium">{r.rawCategory || 'Missing'}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-700 whitespace-nowrap">{r.status}</td>
                          <td className="px-3 py-2 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            {[r.phone1, r.phone2, r.phone3, r.additionalPhones].filter(Boolean).join(', ') || '—'}
                          </td>
                          <td className="px-3 py-2 text-xs tabular-nums text-slate-700 whitespace-nowrap">
                            {r.dob ? (
                              <>
                                <span>{r.dob}</span>
                                {formatAgeFromDob(r.dob) && (
                                  <span className="ml-1 text-slate-500">({formatAgeFromDob(r.dob)})</span>
                                )}
                              </>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600 whitespace-nowrap">{r.emailAddress || '—'}</td>
                          <td className="px-3 py-2 text-xs text-slate-600 max-w-[180px] truncate">{r.address || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            /* STEP 3: Validate, Duplicates & Confirm */
            <div className="space-y-5">
              {/* Summary metrics */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 border-b border-slate-200 pb-4">
                <div>
                  <p className="text-xs text-slate-500">Total</p>
                  <p className="text-xl font-bold text-slate-900 tabular-nums">{summary.total}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Valid</p>
                  <p className="text-xl font-bold text-emerald-700 tabular-nums">{summary.valid}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Invalid</p>
                  <p className="text-xl font-bold text-red-600 tabular-nums">{summary.invalid}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Duplicates</p>
                  <p className="text-xl font-bold text-amber-700 tabular-nums">{summary.duplicates}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">To Import</p>
                  <p className="text-xl font-bold text-[#173782] tabular-nums">
                    {summary.toImport + summary.toUpdate}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">To Skip</p>
                  <p className="text-xl font-bold text-slate-500 tabular-nums">{summary.toSkip}</p>
                </div>
              </div>

              {/* Duplicate policy */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-slate-700">When Patient ID already exists:</span>
                  {(
                    [
                      ['skip', 'Skip existing'],
                      ['update', 'Update existing'],
                      ['review', 'Review manually'],
                    ] as Array<[DuplicateResolution, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setDuplicateResolution(val);
                        setRowActionOverrides({});
                      }}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        duplicateResolution === val
                          ? 'border-[#173782] bg-[#eef2fa] text-[#173782]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showOnlyIssues}
                      onChange={(e) => setShowOnlyIssues(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Show issues &amp; duplicates only
                  </label>
                  {(summary.invalid > 0 || summary.duplicates > 0) && (
                    <button
                      type="button"
                      onClick={downloadErrorReport}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Error Report CSV
                    </button>
                  )}
                </div>
              </div>

              {duplicateResolution === 'update' && summary.duplicates > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  Existing patients matching imported Patient IDs ({summary.toUpdate}) will be updated in Google Sheets when you confirm below.
                </div>
              )}

              {missingIdSummary && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  <strong className="font-semibold">
                    {missingIdSummary.totalMissing} missing ID number
                    {missingIdSummary.totalMissing === 1 ? '' : 's'} not available:
                  </strong>{' '}
                  <span className="font-mono font-semibold">
                    {missingIdSummary.missingRanges.slice(0, 12).join(', ')}
                    {missingIdSummary.missingRanges.length > 12 ? ', ...' : ''}
                  </span>{' '}
                  (kept missed — auto-generated IDs will not reuse these numbers).
                </div>
              )}

              {/* Validation review table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200 max-h-80">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Row</th>
                      <th className="px-3 py-2">Patient ID</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3 py-2">Phone 1</th>
                      <th className="px-3 py-2">Status / Checks</th>
                      <th className="px-3 py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {displayedRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                          No rows match this filter.
                        </td>
                      </tr>
                    ) : (
                      displayedRows.slice(0, 200).map((r) => (
                        <tr key={r.rowIndex} className={r.errors.length > 0 ? 'bg-red-50/40' : ''}>
                          <td className="px-3 py-2 tabular-nums text-slate-500">{r.rowIndex}</td>
                          <td className="px-3 py-2 font-mono tabular-nums text-slate-800">{r.resolvedPatientId}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">{r.patientName || '—'}</td>
                          <td className="px-3 py-2">{r.category || r.rawCategory || '—'}</td>
                          <td className="px-3 py-2 font-mono tabular-nums">{r.phone1 || '—'}</td>
                          <td className="px-3 py-2 max-w-xs">
                            {r.errors.length > 0 ? (
                              <span className="text-red-600 font-medium">{r.errors.join('; ')}</span>
                            ) : r.isDuplicateId ? (
                              <span className="text-amber-700 font-medium">Existing Patient ID found</span>
                            ) : r.warnings.length > 0 ? (
                              <span className="text-slate-600">{r.warnings.join('; ')}</span>
                            ) : (
                              <span className="text-emerald-700">Ready</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {r.errors.length > 0 ? (
                              <span className="text-red-600 font-medium">Skip</span>
                            ) : r.isDuplicateId ? (
                              <select
                                aria-label={`Action for row ${r.rowIndex}`}
                                value={r.action}
                                onChange={(e) =>
                                  setRowActionOverrides((prev) => ({
                                    ...prev,
                                    [r.rowIndex]: e.target.value as 'import' | 'update' | 'skip',
                                  }))
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                              >
                                <option value="skip">Skip</option>
                                <option value="update">Update</option>
                              </select>
                            ) : (
                              <span className="font-medium text-[#173782]">Import</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {displayedRows.length > 200 && (
                <p className="text-xs text-slate-500">
                  Showing first 200 rows in preview table. All {summary.total} rows are included in validation and batch import.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        {!resultSummary && (
          <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4">
            <button
              type="button"
              onClick={() => (step > 1 ? setStep((s) => (s - 1) as 1 | 2) : handleClose())}
              disabled={importing}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {step === 1 ? 'Cancel' : 'Back'}
            </button>

            <div className="flex items-center gap-3">
              {step === 2 && (
                <button
                  type="button"
                  disabled={!mapping.patientName || !mapping.category}
                  onClick={() => setStep(3)}
                  className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-50"
                >
                  Validate Records
                </button>
              )}
              {step === 3 && (
                <button
                  type="button"
                  disabled={importing || summary.toImport + summary.toUpdate === 0}
                  onClick={executeImport}
                  className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-50"
                >
                  {importing
                    ? 'Saving to Google Sheets...'
                    : `Confirm & Import ${summary.toImport + summary.toUpdate} Record(s)`}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
