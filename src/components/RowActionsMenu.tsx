import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';

export interface RowActionItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  dividerAbove?: boolean;
  disabled?: boolean;
}

interface RowActionsMenuProps {
  primaryAction?: {
    label: string;
    onClick: () => void;
    variant?: 'default' | 'subtle';
  };
  items: RowActionItem[];
  ariaLabel?: string;
}

export const RowActionsMenu: React.FC<RowActionsMenuProps> = ({
  primaryAction,
  items,
  ariaLabel = 'More actions',
}) => {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const visibleItems = items.filter(Boolean);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && wrapperRef.current) {
      const rect = wrapperRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setOpenUpward(spaceBelow < 220);
    }
    setOpen((prev) => !prev);
  };

  return (
    <div
      ref={wrapperRef}
      className="relative inline-flex items-center justify-end gap-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      {primaryAction && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            primaryAction.onClick();
          }}
          className={
            primaryAction.variant === 'subtle'
              ? 'h-8 rounded-md px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap'
              : 'h-8 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#173782] hover:bg-blue-50/70 hover:border-blue-200 transition-colors cursor-pointer whitespace-nowrap'
          }
        >
          {primaryAction.label}
        </button>
      )}

      {visibleItems.length > 0 && (
        <>
          <button
            type="button"
            aria-label={ariaLabel}
            aria-expanded={open}
            aria-haspopup="menu"
            onClick={toggleMenu}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
              open
                ? 'border-slate-300 bg-slate-100 text-slate-900'
                : 'border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-800'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {open && (
            <div
              role="menu"
              className={`absolute right-0 z-50 min-w-[176px] rounded-xl border border-slate-200 bg-white py-1.5 shadow-lg shadow-slate-900/10 ${
                openUpward ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
              }`}
            >
              {visibleItems.map((item, idx) => (
                <React.Fragment key={`${item.label}-${idx}`}>
                  {item.dividerAbove && idx > 0 && (
                    <div className="my-1 border-t border-slate-100" />
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(false);
                      item.onClick();
                    }}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      item.danger
                        ? 'text-red-600 hover:bg-red-50'
                        : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    {item.icon && (
                      <span
                        className={`shrink-0 ${
                          item.danger ? 'text-red-500' : 'text-slate-400'
                        }`}
                      >
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
