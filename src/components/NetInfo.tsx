// The (i) next to "Offline" / "Online" in the sidebar: pointing at it (or focusing it) explains the
// Internet access setting in two sentences, with a link that opens it in Settings.
import { useRef, useState } from 'react';

export function NetInfo({ on, onOpen }: { on: boolean; onOpen: () => void }) {
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  const show = () => { window.clearTimeout(timer.current); setOpen(true); };
  const hide = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 250); };
  return (
    <span className="net-info" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      <button className="net-info-btn" aria-label="About Internet access" aria-expanded={open} onClick={() => setOpen((o) => !o)}>i</button>
      {open && (
        <span className="net-info-pop" role="tooltip">
          {on
            ? <>Internet access is on: LMZH can connect outside this PC, for example to download models. Your chats still stay on this PC. You can turn it off in Settings </>
            : <>LMZH is offline: nothing leaves your PC. To download models or send reports, turn on Internet access in Settings </>}
          <button className="link-btn" onClick={() => { setOpen(false); onOpen(); }}>here</button>.
        </span>
      )}
    </span>
  );
}
