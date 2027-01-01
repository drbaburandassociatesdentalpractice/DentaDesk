import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  fullWidth = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-[#173782] bg-white font-semibold text-[#173782] hover:bg-[#eef2fa] transition-colors whitespace-nowrap ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
        } ${fullWidth ? 'w-full' : ''}`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        Install App
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-sm'
        } ${fullWidth ? 'w-full' : ''}`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        Install App
      </button>

      {showGuide && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install DentaDesk"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Install DentaDesk as desktop software
              </h2>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
                <li>Tap the <strong>Share</strong> button in Safari.</li>
                <li>Select <strong>Add to Home Screen</strong>.</li>
              </ol>
            ) : (
              <div className="mt-3 space-y-3 text-sm text-slate-600">
                <p>
                  DentaDesk installs directly on Windows 10 and Windows 11 with no extra installer:
                </p>
                <ul className="list-disc space-y-1.5 pl-5">
                  <li>
                    <strong>Google Chrome:</strong> Click the install icon in the right side of the
                    address bar, or open menu → <em>Save and share</em> → <em>Install DentaDesk</em>.
                  </li>
                  <li>
                    <strong>Microsoft Edge:</strong> Click the app icon in the address bar, or open
                    menu → <em>Apps</em> → <em>Install this site as an app</em>.
                  </li>
                </ul>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-lg bg-[#173782] py-2 text-sm font-semibold text-white hover:bg-[#122b68]"
            >
              Got it
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
