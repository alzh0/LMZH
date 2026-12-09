// A button that asks once before it acts: the first click turns it into "<ask>" for a few seconds,
// a second click does it. Used where one click would remove something with no undo.
import { useEffect, useState } from 'react';

export function ConfirmButton({ label, ask, onConfirm, className = 'btn' }: { label: string; ask: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={`${className} ${armed ? 'danger' : ''}`} onBlur={() => setArmed(false)}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      {armed ? ask : label}
    </button>
  );
}
