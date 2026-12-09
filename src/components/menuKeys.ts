// Keyboard for the top-bar menus: the menu takes focus when it opens,
// arrow keys move between items, Home/End jump, Escape closes and gives focus back.
import { useEffect, type RefObject } from 'react';

const ITEMS = '.menu-item:not(:disabled)';

export function useMenuKeys(box: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const root = box.current;
    const trigger = root?.querySelector<HTMLElement>(':scope > button');
    const items = () => [...(root?.querySelectorAll<HTMLElement>(`.menu ${ITEMS}`) ?? [])];
    // Start on the current choice, else the first item.
    (root?.querySelector<HTMLElement>('.menu .current .menu-item, .menu .menu-item.current') ?? items()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      if (!list.length) return;
      const at = list.indexOf(document.activeElement as HTMLElement);
      let next = -1;
      if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % list.length;
      else if (e.key === 'ArrowUp') next = at < 0 ? list.length - 1 : (at - 1 + list.length) % list.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      else if (e.key === 'Escape') { e.preventDefault(); close(); trigger?.focus(); return; }
      else if (e.key === 'Tab') { close(); return; }
      if (next >= 0) { e.preventDefault(); list[next].focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, box, close]);
}
