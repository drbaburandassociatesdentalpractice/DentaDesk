import React from 'react';
import { CalendarDays, CheckCircle2, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { ThemeToggle } from './ThemeToggle';
import type { AppTheme } from '../hooks/useTheme';

interface SignedOutScreenProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  theme?: AppTheme;
  onToggleTheme?: () => void;
}

export const SignedOutScreen: React.FC<SignedOutScreenProps> = ({
  onSignIn,
  isSigningIn,
  notice,
  theme = 'light',
  onToggleTheme,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <img
              src="/icon.svg"
              alt="DentaDesk"
              className="h-8 w-8 rounded-lg"
            />
            <span className="text-lg font-bold tracking-tight text-[#173782]">
              DentaDesk
            </span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {onToggleTheme && <ThemeToggle theme={theme} onToggle={onToggleTheme} />}
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="grid w-full max-w-5xl items-stretch gap-8 lg:grid-cols-12">
          {/* Left column: Value proposition */}
          <div className="flex flex-col justify-center lg:col-span-7">
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
              Simple patient records and appointment scheduling on your Google account.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-600">
              DentaDesk stores every patient, phone number, doctor, and appointment directly
              inside your clinic&apos;s Google Sheets and syncs visits with Google Calendar across
              every Windows computer.
            </p>

            <div className="mt-8 grid gap-5 sm:grid-cols-2 border-t border-slate-200 pt-7">
              <div className="flex items-start gap-3">
                <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#173782]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Google Sheets database</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Bulk import hundreds of patients from Excel, CSV, or Sheets while preserving IDs and leading zeros.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CalendarDays className="mt-0.5 h-5 w-5 shrink-0 text-[#173782]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Google Calendar sync</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Schedule visits for multiple doctors and keep appointment history preserved when rescheduling.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#173782]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Live upcoming and missed alerts</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Automatic 30-minute missed appointment detection with persistent pop-up alerts and Apps Script triggers.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#173782]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Ortho, General, and Aligner</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Zero medical clutter — built strictly for patient lists, phone numbers, categories, and visits.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right column: Official Google Sign-In card */}
          <div className="flex items-center lg:col-span-5">
            <div className="w-full rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
              <img src="/icon.svg" alt="DentaDesk" className="h-11 w-11 rounded-xl" />
              <h2 className="mt-5 text-xl font-semibold text-slate-900">
                Sign in to DentaDesk
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Connect your Google account to access your clinic&apos;s central Google Sheets
                database, Drive spreadsheets for import, and Google Calendar events.
              </p>

              <div className="mt-6 space-y-2 border-t border-slate-100 pt-5 text-xs text-slate-600">
                <p>Connected services requested:</p>
                <ul className="space-y-1.5 text-slate-700 font-medium">
                  <li>Google Sheets — patient &amp; appointment database</li>
                  <li>Google Drive — select spreadsheets for import</li>
                  <li>Google Calendar — create &amp; sync visit events</li>
                </ul>
              </div>

              {notice && (
                <div
                  role="alert"
                  className="mt-5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                >
                  {notice}
                </div>
              )}

              <div className="mt-6">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button w-full"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        className="block h-5 w-5"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Signing in...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
              </div>

              <p className="mt-4 text-center text-xs text-slate-500">
                No passwords stored. Your session stays signed in on this device until you sign out.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
