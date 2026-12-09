// LMZH's own drop-down, drawn as the app's own menu (no Windows box, no blue highlight): a button
// that opens a raised menu with rounded corners, a soft shadow, a quiet hover row and a ✓ on the
// current choice. Arrow keys, Home/End, Enter, Escape and Tab work as in the other menus.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { IconChevron } from './Icons';
import { useMenuKeys } from './menuKeys';

export type SelectOption<T extends string | number> = { value: T; label: string; sub?: string };

type Props<T extends string | number> = {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  label: string; // what it chooses, for screen readers ("Context length")
  disabled?: boolean;
  className?: string;
  up?: boolean; // open above the button (the message box sits at the bottom)
  display?: string; // the button's text, when it differs from the chosen option's label
};

export function Select<T extends string | number>({ value, options, onChange, label, disabled, className = '', up, display }: Props<T>) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useMenuKeys(box, open, useCallback(() => setOpen(false), []));

  const current = options.find((o) => o.value === value);
  const button = () => box.current?.querySelector<HTMLElement>(':scope > button');
  const pick = (v: T) => { setOpen(false); if (v !== value) onChange(v); button()?.focus(); };
  // Like a Windows drop-down: arrow keys on the closed button open the menu.
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setOpen(true); }
  };

  return (
    <div className={`select ${up ? 'up' : ''}`} ref={box}>
      {/* `value` keeps working like a <select>'s (the self-test reads it). */}
      <button type="button" className={`select-btn ${className}`} value={String(value)} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label ?? value}`}
        onClick={() => setOpen((o) => !o)} onKeyDown={onKey}>
        <span className="select-label">{display ?? current?.label ?? String(value)}</span><IconChevron />
      </button>
      {open && (
        <div className="menu select-menu" role="listbox" aria-label={label}>
          {options.map((o) => (
            <button type="button" key={String(o.value)} role="option" aria-selected={o.value === value}
              className={`menu-item ${o.value === value ? 'current' : ''}`} onClick={() => pick(o.value)}>
              <span className="menu-title">{o.label}</span>
              {o.sub && <span className="menu-sub">{o.sub}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
