// Keyboard shortcuts (common ones where they exist) and their list (Ctrl+/).
import { useEffect } from 'react';
import { IconX } from './components/Icons';
import { usePrefsValue } from './prefs';

export const SHORTCUTS: { keys: string; what: string }[] = [
  { keys: 'Ctrl+Shift+O', what: 'New chat (Ctrl+N works too)' },
  { keys: 'Ctrl+K', what: 'Search chats' },
  { keys: 'Ctrl+.', what: 'Show or hide the sidebar' },
  { keys: 'Ctrl+,', what: 'Settings' },
  { keys: 'Shift+Esc', what: 'Go to the message box' },
  { keys: 'Esc', what: 'Stop the reply' },
  { keys: 'Enter', what: 'Send (Shift+Enter for a new line)' },
  { keys: 'Ctrl+/', what: 'This list' },
];

export type ShortcutActions = {
  newChat: () => void; search: () => void; toggleSidebar: () => void; settings: () => void;
  focusBox: () => void; stop: () => void; list: () => void;
  /** Ctrl+R: a new version of the last reply (does nothing unless turned on in Settings). */
  retry?: () => void;
};

/** Listens for the shortcuts anywhere in the window. */
export function useShortcuts(a: ShortcutActions) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      let act: (() => void) | null = null;
      if (ctrl && e.shiftKey && k === 'o') act = a.newChat;
      else if (ctrl && !e.shiftKey && k === 'n') act = a.newChat;
      else if (ctrl && k === 'k') act = a.search;
      else if (ctrl && k === '.') act = a.toggleSidebar;
      else if (ctrl && k === ',') act = a.settings;
      else if (ctrl && k === '/') act = a.list;
      else if (ctrl && !e.shiftKey && !e.altKey && k === 'r' && a.retry) act = a.retry;
      else if (e.shiftKey && k === 'escape') act = a.focusBox;
      else if (!ctrl && !e.shiftKey && k === 'escape' && escapeMeansStop(e)) act = a.stop;
      // The welcome screen, a report or the skill viewer keeps the keyboard: nothing opens hidden behind them.
      if (act && act !== a.stop && document.querySelector('.welcome-modal, .report-modal, .skill-viewer')) return;
      if (act === a.search && document.querySelector('.settings-modal')) return; // the sidebar search is behind Settings
      if (act) { e.preventDefault(); act(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [a]);
}

/**
 * Escape stops the reply only when nothing else used it: a menu, a dialog or a field being edited
 * (a rename, a search) closes or cancels on Escape instead, without stopping the answer.
 */
function escapeMeansStop(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing) return false;
  if (document.querySelector('.menu, .select-menu, [role="dialog"], [aria-modal="true"]')) return false;
  const t = e.target instanceof HTMLElement ? e.target : null;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || (t.tagName === 'TEXTAREA' && t.id !== 'composer-box'))) return false;
  return true;
}

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const behave = usePrefsValue().behave;
  // The list follows Settings › General › Chat options (the send key, Ctrl+R).
  const list = SHORTCUTS.map((s) => (s.keys === 'Enter' && behave.sendKey === 'shift-enter' ? { keys: 'Shift+Enter', what: 'Send (Enter for a new line)' } : s));
  if (behave.ctrlRRetry) list.splice(list.length - 1, 0, { keys: 'Ctrl+R', what: 'Retry the last reply' });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div className="dialog shortcuts" role="dialog" aria-label="Keyboard shortcuts" onMouseDown={(e) => e.stopPropagation()}>
        <div className="dialog-head"><h3>Keyboard shortcuts</h3><button className="icon-btn" onClick={onClose} aria-label="Close (Esc)"><IconX /></button></div>
        {list.map((s) => (
          <div className="shortcut-row" key={s.keys}>
            <span>{s.what}</span>
            <span className="keys">{s.keys.split('+').map((k) => <kbd key={k}>{k}</kbd>)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
