import React from 'react';
import { Contrast, Sun } from 'lucide-react';
import type { AppTheme } from '../hooks/useTheme';

interface ThemeToggleProps {
  theme: AppTheme;
  onToggle: () => void;
  compact?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  theme,
  onToggle,
  compact = false,
}) => {
  const isBw = theme === 'bw';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={isBw}
      aria-label={isBw ? 'Switch to light theme' : 'Switch to black and white theme'}
      title={isBw ? 'Switch to Light Mode' : 'Switch to Black & White Mode'}
      className="theme-toggle-btn inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      {isBw ? (
        <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Contrast className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      {!compact && <span>{isBw ? 'Light' : 'B&W'}</span>}
    </button>
  );
};
