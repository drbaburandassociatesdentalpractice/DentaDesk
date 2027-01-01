import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Table2,
  UserPlus,
} from 'lucide-react';
import type {
  AppSettings,
  SyncLogEntry,
  UserRecord,
  UserRole,
} from '../types';
import type { CalendarOption } from '../services/api';
import {
  generateAppsScriptCode,
  generateAppsScriptManifest,
} from '../utils/appsScriptGenerator';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface SettingsPageProps {
  settings: AppSettings;
  users: UserRecord[];
  logs: SyncLogEntry[];
  calendars: CalendarOption[];
  currentUserEmail: string;
  currentUserRole: UserRole;
  busy: boolean;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onAddUser: (email: string, name: string, role: UserRole) => Promise<void>;
  onUpdateUser: (user: UserRecord, patch: Partial<UserRecord>) => Promise<void>;
  onReconnectSpreadsheet: () => void;
  onRefreshCalendars: () => Promise<void>;
  onOpenSheetEditor?: () => void;
}

type SettingsTab = 'google' | 'appointments' | 'notifications' | 'users' | 'automation';

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  users,
  logs,
  calendars,
  currentUserEmail,
  currentUserRole,
  busy,
  onSaveSettings,
  onAddUser,
  onUpdateUser,
  onReconnectSpreadsheet,
  onRefreshCalendars,
  onOpenSheetEditor,
}) => {
  const isAdmin = currentUserRole === 'Administrator';
  const [tab, setTab] = useState<SettingsTab>('google');
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [copiedScript, setCopiedScript] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add user form
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('Reception');

  // Browser notification permission status
  const [browserPerm, setBrowserPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const appsScriptCode = useMemo(() => generateAppsScriptCode(draft), [draft]);
  const appsScriptManifest = useMemo(
    () => generateAppsScriptManifest(draft.timeZone),
    [draft.timeZone]
  );

  const handleSave = async (patch: Partial<AppSettings>) => {
    setError(null);
    setSavedNotice(null);
    try {
      await onSaveSettings(patch);
      setSavedNotice('Settings saved to Google Sheets.');
      setTimeout(() => setSavedNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    }
  };

  const requestBrowserPermission = async () => {
    if (typeof Notification === 'undefined') {
      setBrowserPerm('unsupported');
      return;
    }
    const result = await Notification.requestPermission();
    setBrowserPerm(result);
  };

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyScript = async () => {
    await navigator.clipboard.writeText(appsScriptCode);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2500);
  };

  const handleAddUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await onAddUser(newUserEmail.trim(), newUserName.trim(), newUserRole);
      setNewUserEmail('');
      setNewUserName('');
      setNewUserRole('Reception');
      setSavedNotice('User added to Google Sheets.');
      setTimeout(() => setSavedNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add user.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Settings</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Role: <strong className="font-semibold text-slate-700">{currentUserRole}</strong> · {currentUserEmail}
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit max-w-full overflow-x-auto">
        {(
          [
            ['google', 'Google Integration'],
            ['appointments', 'Appointments'],
            ['notifications', 'Notifications'],
            ['users', 'Users & Roles'],
            ['automation', 'Apps Script Automation'],
          ] as Array<[SettingsTab, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === k ? 'bg-white text-[#173782] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {savedNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {savedNotice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {tab === 'google' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Google Account</h2>
              <p className="mt-1 text-sm text-slate-600">{settings.connectedAccount || currentUserEmail}</p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Connected Spreadsheet</h2>
              <p className="mt-1 text-sm font-medium text-slate-800">{settings.spreadsheetName}</p>
              <p className="mt-0.5 font-mono text-xs text-slate-500 break-all">{settings.spreadsheetId}</p>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-medium">
                <a
                  href={`https://docs.google.com/spreadsheets/d/${settings.spreadsheetId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#173782] hover:underline"
                >
                  Open in Google Sheets
                  <ExternalLink className="h-3 w-3" />
                </a>
                {onOpenSheetEditor && (currentUserRole === 'Administrator' || currentUserRole === 'Reception') && (
                  <button
                    type="button"
                    onClick={onOpenSheetEditor}
                    className="inline-flex items-center gap-1 text-[#173782] hover:underline"
                  >
                    <Table2 className="h-3 w-3" />
                    Edit Sheet in App
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={onReconnectSpreadsheet}
                    className="text-slate-600 hover:underline"
                  >
                    Switch Spreadsheet
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="settings-cal" className="text-sm font-semibold text-slate-900">
                Appointment Google Calendar
              </label>
              <button
                type="button"
                onClick={onRefreshCalendars}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#173782] hover:underline"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh calendars
              </button>
            </div>
            <select
              id="settings-cal"
              disabled={!isAdmin}
              value={draft.calendarId}
              onChange={(e) => {
                const cal = calendars.find((c) => c.id === e.target.value);
                setDraft((prev) => ({
                  ...prev,
                  calendarId: e.target.value,
                  calendarName: cal?.summary || e.target.value,
                }));
              }}
              className="w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50"
            >
              <option value="primary">Primary Calendar</option>
              {calendars
                .filter((c) => c.id !== 'primary')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.summary} {c.primary ? '(Primary)' : ''}
                  </option>
                ))}
            </select>
            {isAdmin && (
              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    handleSave({
                      calendarId: draft.calendarId,
                      calendarName: draft.calendarName,
                    })
                  }
                  className="rounded-lg bg-[#173782] px-4 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
                >
                  Save Calendar Connection
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'appointments' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 max-w-2xl">
          <div>
            <label htmlFor="set-clinic-name" className="block text-sm font-medium text-slate-700">
              Clinic Name
            </label>
            <input
              id="set-clinic-name"
              disabled={!isAdmin}
              type="text"
              value={draft.clinicName}
              onChange={(e) => setDraft((p) => ({ ...p, clinicName: e.target.value }))}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="set-duration" className="block text-sm font-medium text-slate-700">
                Default Duration (min)
              </label>
              <input
                id="set-duration"
                disabled={!isAdmin}
                type="number"
                min={5}
                max={240}
                value={draft.defaultDurationMinutes}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, defaultDurationMinutes: Number(e.target.value) || 30 }))
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="set-grace" className="block text-sm font-medium text-slate-700">
                Missed Grace Period (min)
              </label>
              <input
                id="set-grace"
                disabled={!isAdmin}
                type="number"
                min={5}
                max={240}
                value={draft.gracePeriodMinutes}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, gracePeriodMinutes: Number(e.target.value) || 30 }))
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="set-tz" className="block text-sm font-medium text-slate-700">
                Time Zone
              </label>
              <input
                id="set-tz"
                disabled={!isAdmin}
                type="text"
                value={draft.timeZone}
                onChange={(e) => setDraft((p) => ({ ...p, timeZone: e.target.value }))}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draft.allowDoctorNotes !== false}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, allowDoctorNotes: e.target.checked }))
                }
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                <span className="font-medium text-slate-900 block">
                  Allow Doctor-role accounts to post &amp; delete patient notes
                </span>
                <span className="text-xs text-slate-500">
                  When unchecked, only Administrators and Reception staff can add or remove notes on patient profiles. Staff can still attribute notes to a doctor using the &ldquo;Posted by&rdquo; dropdown.
                </span>
              </span>
            </label>
          </div>

          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                handleSave({
                  clinicName: draft.clinicName,
                  defaultDurationMinutes: draft.defaultDurationMinutes,
                  gracePeriodMinutes: draft.gracePeriodMinutes,
                  timeZone: draft.timeZone,
                  allowDoctorNotes: draft.allowDoctorNotes !== false,
                })
              }
              className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
            >
              Save Appointment &amp; Note Settings
            </button>
          )}
        </div>
      )}

      {tab === 'notifications' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5 max-w-2xl">
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Alert Intervals</h2>
            {(
              [
                ['reminder24hEnabled', '24 hours before appointment'],
                ['reminder1hEnabled', '1 hour before appointment'],
                ['reminder15mEnabled', '15 minutes before appointment'],
                ['missedAlertsEnabled', 'Missed appointment alerts'],
                ['browserNotificationsEnabled', 'Show desktop browser alerts when app tab is open'],
                ['emailNotificationsEnabled', 'Send email alerts via Google Apps Script trigger'],
              ] as Array<[keyof AppSettings, string]>
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={Boolean(draft[key])}
                  onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.checked }))}
                  className="rounded border-slate-300"
                />
                {label}
              </label>
            ))}
          </div>

          <div>
            <label htmlFor="set-recipients" className="block text-sm font-medium text-slate-700">
              Email Notification Recipients (comma-separated)
            </label>
            <input
              id="set-recipients"
              disabled={!isAdmin}
              type="text"
              value={draft.notificationRecipients}
              onChange={(e) =>
                setDraft((p) => ({ ...p, notificationRecipients: e.target.value }))
              }
              placeholder="drbaburandassociates@gmail.com, reception@clinic.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-2">
            <p className="font-semibold text-slate-800">
              Browser notification permission: <span className="capitalize">{browserPerm}</span>
            </p>
            <p>
              Desktop pop-up alerts work inside the app tab and via the browser Notification API
              while open. For reliable alerts when all computers are switched off, deploy the
              Google Apps Script automation (next tab) and keep Google Calendar reminders enabled.
            </p>
            {browserPerm !== 'granted' && browserPerm !== 'unsupported' && (
              <button
                type="button"
                onClick={requestBrowserPermission}
                className="rounded-md border border-[#173782] bg-white px-3 py-1.5 text-xs font-semibold text-[#173782] hover:bg-[#eef2fa]"
              >
                Enable Browser Alerts
              </button>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                handleSave({
                  reminder24hEnabled: draft.reminder24hEnabled,
                  reminder1hEnabled: draft.reminder1hEnabled,
                  reminder15mEnabled: draft.reminder15mEnabled,
                  missedAlertsEnabled: draft.missedAlertsEnabled,
                  browserNotificationsEnabled: draft.browserNotificationsEnabled,
                  emailNotificationsEnabled: draft.emailNotificationsEnabled,
                  notificationRecipients: draft.notificationRecipients,
                })
              }
              className="rounded-lg bg-[#173782] px-5 py-2 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60"
            >
              Save Notification Settings
            </button>
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-5">
          {isAdmin && (
            <form
              onSubmit={handleAddUserSubmit}
              className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-12 items-end"
            >
              <div className="sm:col-span-5">
                <label htmlFor="usr-email" className="block text-xs font-medium text-slate-700">
                  Google Email
                </label>
                <input
                  id="usr-email"
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={(e) => setNewUserEmail(e.target.value)}
                  placeholder="staff@gmail.com"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="usr-name" className="block text-xs font-medium text-slate-700">
                  Display Name
                </label>
                <input
                  id="usr-name"
                  type="text"
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  placeholder="Reception Desk"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="usr-role" className="block text-xs font-medium text-slate-700">
                  Role
                </label>
                <select
                  id="usr-role"
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                >
                  <option value="Administrator">Administrator</option>
                  <option value="Reception">Reception</option>
                  <option value="Doctor">Doctor</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#173782] px-3 py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
                >
                  <UserPlus className="h-4 w-4" />
                  Add User
                </button>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <p className="border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
              Remember to also share the Google Spreadsheet and Google Calendar with authorized staff Google accounts.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Google Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.userId}>
                      <td className="px-4 py-3 font-medium text-slate-900">{u.name}</td>
                      <td className="px-4 py-3 text-slate-600">{u.email}</td>
                      <td className="px-4 py-3">
                        {isAdmin && u.email !== settings.connectedAccount ? (
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            onChange={(e) =>
                              onUpdateUser(u, { role: e.target.value as UserRole })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="Administrator">Administrator</option>
                            <option value="Reception">Reception</option>
                            <option value="Doctor">Doctor</option>
                          </select>
                        ) : (
                          <span className="font-medium text-slate-800">{u.role}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={u.status === 'Active' ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                          {u.status}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="px-4 py-3 text-right">
                          {u.email !== settings.connectedAccount && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateUser(u, {
                                  status: u.status === 'Active' ? 'Inactive' : 'Active',
                                })
                              }
                              className="text-xs font-medium text-slate-600 hover:underline"
                            >
                              {u.status === 'Active' ? 'Deactivate' : 'Reactivate'}
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'automation' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Google Apps Script Background Automation
                </h2>
                <p className="mt-1 max-w-2xl text-sm text-slate-600">
                  This script runs on Google&apos;s servers every 5 minutes — even when all clinic
                  computers are turned off — to detect missed appointments, update Google Calendar,
                  create persistent notifications, and send email alerts.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#173782] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#122b68]"
                >
                  {copiedScript ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedScript ? 'Copied!' : 'Copy Code.gs'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('Code.gs', appsScriptCode)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Code.gs
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('appsscript.json', appsScriptManifest)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  appsscript.json
                </button>
              </div>
            </div>

            <ol className="list-decimal space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 px-8 py-4 text-sm text-slate-700">
              <li>
                Open{' '}
                <a
                  href="https://script.google.com"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-[#173782] hover:underline"
                >
                  script.google.com
                </a>{' '}
                using your clinic Google account ({settings.connectedAccount || currentUserEmail}).
              </li>
              <li>Click <strong>New project</strong> and name it <em>DentaDesk Automation</em>.</li>
              <li>Replace everything in <code>Code.gs</code> with the generated code below and save.</li>
              <li>In Project Settings, verify the time zone is set to <strong>{draft.timeZone}</strong>.</li>
              <li>Select <code>setupTriggers</code> from the toolbar dropdown and click <strong>Run</strong> once, approving Google permissions.</li>
            </ol>

            <p className="text-xs text-slate-500">
              Triggers must be installed once inside Google Apps Script. DentaDesk does not install Apps Script triggers automatically.
            </p>

            <pre className="max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-900 p-4 text-xs text-slate-100 font-mono leading-relaxed">
              {appsScriptCode}
            </pre>
          </div>

          {logs.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3">
                <h3 className="text-sm font-semibold text-slate-900">Recent Automation &amp; Sync Logs</h3>
              </div>
              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
                {logs.map((l, i) => (
                  <div key={i} className="flex flex-wrap gap-3 px-5 py-2.5">
                    <span className="font-mono text-slate-400 tabular-nums">
                      {new Date(l.timestamp).toLocaleString()}
                    </span>
                    <span
                      className={`font-semibold ${
                        l.level === 'ERROR'
                          ? 'text-red-600'
                          : l.level === 'WARN'
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {l.level}
                    </span>
                    <span className="font-medium text-slate-700">{l.source}</span>
                    <span className="text-slate-600">{l.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
