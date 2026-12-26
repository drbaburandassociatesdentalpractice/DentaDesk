import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, FolderOpen, LogOut, Plus, RefreshCw } from 'lucide-react';
import { clinicApi, type DriveSpreadsheetItem } from '../services/api';

interface SpreadsheetSetupScreenProps {
  userEmail: string;
  onCreateNew: (timeZone: string) => Promise<void>;
  onConnectExisting: (spreadsheetId: string, timeZone: string) => Promise<void>;
  onRetrySearch?: () => void;
  onLogout: () => void;
  busy: boolean;
  error: string | null;
}

export const SpreadsheetSetupScreen: React.FC<SpreadsheetSetupScreenProps> = ({
  userEmail,
  onCreateNew,
  onConnectExisting,
  onRetrySearch,
  onLogout,
  busy,
  error,
}) => {
  const defaultTz =
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Karachi'
      : 'Asia/Karachi';
  const [timeZone, setTimeZone] = useState(defaultTz);
  const [showPicker, setShowPicker] = useState(false);
  const [files, setFiles] = useState<DriveSpreadsheetItem[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [manualId, setManualId] = useState('');
  const [pickerError, setPickerError] = useState<string | null>(null);

  useEffect(() => {
    if (!showPicker) return;
    let active = true;
    setLoadingFiles(true);
    setPickerError(null);
    clinicApi
      .listDriveSpreadsheets()
      .then((res) => {
        if (active) setFiles(res.files);
      })
      .catch((err) => {
        if (active) setPickerError(err.message || 'Could not list Drive spreadsheets.');
      })
      .finally(() => {
        if (active) setLoadingFiles(false);
      });
    return () => {
      active = false;
    };
  }, [showPicker]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap">
            <img src="/icon.svg" alt="DentaDesk" className="h-8 w-8 rounded-lg" />
            <span className="text-lg font-bold tracking-tight text-[#173782]">DentaDesk</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <span className="hidden sm:inline text-slate-600">{userEmail}</span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 py-12">
        <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#eef2fa] text-[#173782]">
            <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900">
            Connect your Google Sheets database
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            No <strong className="font-semibold text-slate-900">PATIENT MANAGEMENT SYSTEM</strong>{' '}
            spreadsheet was found in your Google Drive yet. Create it once or connect an existing
            spreadsheet—after that, DentaDesk will open it automatically every time you sign in
            with this Google account.
          </p>

          <div className="mt-6">
            <label htmlFor="setup-timezone" className="block text-sm font-medium text-slate-700">
              Clinic time zone
            </label>
            <input
              id="setup-timezone"
              type="text"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              placeholder="Asia/Karachi"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-[#173782]"
            />
            <p className="mt-1 text-xs text-slate-500">
              Used consistently for appointment schedules, calendar events, and missed appointment detection.
            </p>
          </div>

          {error && (
            <div role="alert" className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => onCreateNew(timeZone.trim() || defaultTz)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#173782] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#122b68] transition-colors disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {busy ? 'Setting up...' : 'Create PATIENT MANAGEMENT SYSTEM'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowPicker((v) => !v)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <FolderOpen className="h-4 w-4" />
              Connect existing spreadsheet
            </button>
            {onRetrySearch && (
              <button
                type="button"
                disabled={busy}
                onClick={onRetrySearch}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <RefreshCw className="h-4 w-4" />
                Check Drive again
              </button>
            )}
          </div>

          {showPicker && (
            <div className="mt-6 border-t border-slate-200 pt-5 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Select from Google Drive</h2>
                {loadingFiles && <p className="mt-2 text-xs text-slate-500">Loading spreadsheets...</p>}
                {pickerError && <p className="mt-2 text-xs text-red-600">{pickerError}</p>}
                {!loadingFiles && !pickerError && files.length === 0 && (
                  <p className="mt-2 text-xs text-slate-500">No spreadsheets found in Drive.</p>
                )}
                {!loadingFiles && files.length > 0 && (
                  <ul className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
                    {files.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">{f.name}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            Modified {new Date(f.modifiedTime).toLocaleDateString()}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onConnectExisting(f.id, timeZone.trim() || defaultTz)}
                          className="shrink-0 rounded-md border border-[#173782] px-3 py-1 text-xs font-semibold text-[#173782] hover:bg-[#eef2fa]"
                        >
                          Connect
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualId}
                  onChange={(e) => setManualId(e.target.value)}
                  placeholder="Or paste Spreadsheet ID..."
                  aria-label="Spreadsheet ID"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 font-mono"
                />
                <button
                  type="button"
                  disabled={busy || !manualId.trim()}
                  onClick={() => onConnectExisting(manualId.trim(), timeZone.trim() || defaultTz)}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  Use ID
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
