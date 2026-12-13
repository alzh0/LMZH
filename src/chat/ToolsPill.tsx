// The "Tools" pill under the message box: the tool servers and the code runner, each with an on/off switch.
// Shown only when there is something to switch (a tool server added, or the code runner on), so the message
// box looks as before for everyone else.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CodeRunnerStatus, McpStatus } from '../lmzh';
import { useMenuKeys } from '../components/menuKeys';

export function ToolsPill() {
  const [mcp, setMcp] = useState<McpStatus | null>(null);
  const [code, setCode] = useState<CodeRunnerStatus | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(() => {
    window.lmzh.mcp.status().then(setMcp).catch(() => {});
    window.lmzh.code.status().then(setCode).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!open) return;
    load();
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open, load]);
  useMenuKeys(box, open, useCallback(() => setOpen(false), []));
  const servers = mcp?.on ? mcp.servers : [];
  if (!servers.length && !code?.on) return null;
  const count = servers.filter((s) => s.enabled).length + (code?.on ? 1 : 0);
  return (
    <div className="picker tools-picker" ref={box}>
      <button className={`tool-pill ${count ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        title="Tools the model may ask to use (each use is asked first)">Tools {count}</button>
      {open && (
        <div className="menu up tools-menu" role="menu">
          {servers.map((s) => (
            <label key={s.id} className="menu-item tools-item" role="menuitemcheckbox" aria-checked={s.enabled}>
              <span className="menu-title">{s.name}</span>
              <span className="menu-sub">{s.state === 'ready' ? `${s.tools.length} tool${s.tools.length === 1 ? '' : 's'}` : s.state === 'error' ? 'Not working' : s.enabled ? 'Starting…' : 'Off'}</span>
              <input type="checkbox" checked={s.enabled} onChange={async (e) => setMcp(await window.lmzh.mcp.set({ id: s.id, enabled: e.target.checked }))} />
            </label>
          ))}
          <label className="menu-item tools-item" role="menuitemcheckbox" aria-checked={!!code?.on}>
            <span className="menu-title">Code runner</span>
            <span className="menu-sub">JavaScript in a sealed sandbox</span>
            <input type="checkbox" checked={!!code?.on} onChange={async (e) => setCode(await window.lmzh.code.set(e.target.checked))} />
          </label>
          <div className="menu-sub pad">Each use is asked in the chat first. More in Skills.</div>
        </div>
      )}
    </div>
  );
}
