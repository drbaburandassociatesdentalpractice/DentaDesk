import React from 'react';
import { LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import type { AppTheme } from '../hooks/useTheme';

interface SessionReconnectScreenProps {
  displayName: string | null;
  email: string;
  photoURL: string | null;
  isReconnecting: boolean;
  notice: string | null;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onReconnect: () => void;
  onSwitchAccount: () => void;
  onLogout: () => void;
}

export const SessionReconnectScreen: React.FC<SessionReconnectScreenProps> = ({
  displayName,
  email,
  photoURL,
  isReconnecting,
  notice,
  theme = 'light',
  onToggleTheme,
  onReconnect,
  onSwitchAccount,
  onLogout,
}) => {
  const label = displayName?.trim() || email || 'your Google account';
  const initials = label
    .split(/\s+|@/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'D';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="DentaDesk" className="h-8 w-8 rounded-lg" />
            <span className="text-lg font-bold tracking-tight text-[#173782]">DentaDesk</span>
          </div>
          {onToggleTheme && <ThemeToggle theme={theme} onToggle={onToggleTheme} />}
        </div>

        <div className="mt-6 flex items-center gap-3.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          {photoURL ? (
            <img
              src={photoURL}
              alt={label}
              referrerPolicy="no-referrer"
              className="h-11 w-11 shrink-0 rounded-full border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#173782] text-sm font-bold text-white">
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{label}</p>
            <p className="truncate text-xs text-slate-600">{email}</p>
            <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Still signed in on this device
            </p>
          </div>
        </div>

        <h1 className="mt-5 text-xl font-bold text-slate-900">
          Resume Google Sheets connection
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          You are still signed in to DentaDesk. Google security expires background Sheet &amp; Calendar access after about 1 hour — click below to refresh it in one step.
        </p>

        {notice && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900"
          >
            {notice}
          </div>
        )}

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={onReconnect}
            disabled={isReconnecting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#173782] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#122b68] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`h-4 w-4 shrink-0 ${isReconnecting ? 'animate-spin' : ''}`} />
            {isReconnecting ? 'Reconnecting...' : 'Continue to DentaDesk'}
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onSwitchAccount}
              disabled={isReconnecting}
              className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Switch account
            </button>
            <button
              type="button"
              onClick={onLogout}
              disabled={isReconnecting}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
