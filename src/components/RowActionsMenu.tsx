import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

interface MenuCoords {
  top: number;
  left: number;
  maxHeight: number;
}

const MENU_WIDTH = 188;
const VIEWPORT_MARGIN = 8;
const GAP = 6;

export const RowActionsMenu: React.FC<RowActionsMenuProps> = ({
  primaryAction,
  items,
  ariaLabel = 'More actions',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const visibleItems = items.filter(Boolean);

  const computePosition = (menuEl?: HTMLDivElement | null) => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const estimatedHeight = Math.min(visibleItems.length * 40 + 20, 320);
    const actualWidth = menuEl?.offsetWidth || MENU_WIDTH;
    const actualHeight = menuEl?.offsetHeight || estimatedHeight;

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN - GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - GAP;

    const openUpward = spaceBelow < actualHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, openUpward ? spaceAbove : spaceBelow);
    const clampedHeight = Math.min(actualHeight, maxHeight);

    let top = openUpward ? rect.top - clampedHeight - GAP : rect.bottom + GAP;
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - clampedHeight - VIEWPORT_MARGIN));

    let left = rect.right - actualWidth;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - actualWidth - VIEWPORT_MARGIN));

    setCoords({ top, left, maxHeight });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition(menuRef.current);
  }, [open, visibleItems.length]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScroll = (e: Event) => {
      // Allow scrolling inside the menu itself if the viewport is very short
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };

    const handleResize = () => setOpen(false);

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open]);

  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }
    computePosition(null);
    setOpen(true);
  };

  const menuPortal =
    open && coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              minWidth: `${MENU_WIDTH}px`,
              maxHeight: `${coords.maxHeight}px`,
            }}
            onClick={(e) => e.stopPropagation()}
            className="z-[110] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/15"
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
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={wrapperRef}
      className="relative inline-flex items-center justify-end gap-1.5 shrink-0"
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
              ? 'h-8 shrink-0 rounded-md px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap'
              : 'h-8 shrink-0 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#173782] hover:bg-blue-50/70 hover:border-blue-200 transition-colors cursor-pointer whitespace-nowrap'
          }
        >
          {primaryAction.label}
        </button>
      )}

      {visibleItems.length > 0 && (
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={toggleMenu}
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer ${
            open
              ? 'border-slate-300 bg-slate-100 text-slate-900'
              : 'border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-800'
          }`}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      )}

      {menuPortal}
    </div>
  );
};
