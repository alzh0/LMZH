// One tooltip for the whole app: every hover label (an element's `data-tip`, or its `title`) is drawn here,
// in a layer above everything, so it always has the same look and is never cut off by a sidebar, a card
// or the window's edge. It sits above its element, below when there is no room above, and is moved
// sideways to stay inside the window.
//
// A `title` would also open Windows' own tooltip (a plain box), so while the pointer is on the element the
// title is set aside and put back when the pointer leaves: screen readers and tests still find it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { placeTip } from './tipPlace';

const DELAY = 450; // ms before a label shows

type Tip = { text: string; el: HTMLElement; below: boolean };

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let cur: HTMLElement | null = null;
    let saved: string | null = null; // the element's title, set aside while it is hovered
    let timer = 0;
    let watch: MutationObserver | null = null;
    const textOf = (el: HTMLElement) => (el.getAttribute('data-tip') || saved || '').trim();
    const hide = () => {
      window.clearTimeout(timer);
      watch?.disconnect(); watch = null;
      if (cur && saved !== null && !cur.hasAttribute('title')) cur.setAttribute('title', saved);
      cur = null; saved = null;
      setTip(null);
    };
    const start = (el: HTMLElement, now: boolean) => {
      hide();
      if (el.closest('[data-no-tip]')) return;
      cur = el;
      if (el.hasAttribute('title')) { saved = el.getAttribute('title'); el.removeAttribute('title'); }
      if (!textOf(el)) return;
      const open = () => {
        if (cur !== el || !el.isConnected) return;
        setTip({ text: textOf(el), el, below: el.getAttribute('data-tip-pos')?.startsWith('below') === true });
        // A label that changes while it shows ("Copy" -> "Copied") follows its element.
        watch = new MutationObserver(() => { if (cur === el) { const t = textOf(el); if (t) setTip((x) => (x && x.el === el ? { ...x, text: t } : x)); else setTip(null); } });
        watch.observe(el, { attributes: true, attributeFilter: ['data-tip'] });
      };
      if (now) open(); else timer = window.setTimeout(open, DELAY);
    };
    const target = (e: Event) => ((e.target as Element | null)?.closest?.('[data-tip], [title]') as HTMLElement | null) ?? null;
    const over = (e: PointerEvent) => {
      const el = target(e);
      if (el === cur) return;
      if (!el) { hide(); return; }
      start(el, false);
    };
    const focus = (e: FocusEvent) => {
      const el = target(e);
      if (el && el.matches(':focus-visible') && el !== cur) start(el, true);
    };
    const leaveWindow = (e: PointerEvent) => { if (!e.relatedTarget) hide(); };
    const blur = (e: FocusEvent) => { if (e.target === cur) hide(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', leaveWindow);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', blur);
    document.addEventListener('keydown', key, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', leaveWindow);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', blur);
      document.removeEventListener('keydown', key, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // Measure the label once it is drawn, then put it where it fits.
  useLayoutEffect(() => {
    if (!tip || !box.current) { setPos(null); return; }
    const r = tip.el.getBoundingClientRect();
    const b = box.current.getBoundingClientRect();
    setPos(placeTip(r, b, { width: window.innerWidth, height: window.innerHeight }, tip.below));
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={box} className={`tip-layer ${pos ? 'on' : ''}`} aria-hidden="true"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}>{tip.text}</div>
  );
}
