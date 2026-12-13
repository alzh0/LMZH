// Settings › Skills and tools: skills (the open Agent Skills format) and tools from MCP servers
// (the open Model Context Protocol). Both are on, but nothing happens until the user adds a skill
// or a tool server (or turns on one of LMZH's own example skills). Every tool use is asked in the chat.
import { ConfirmButton } from './ConfirmButton';
import { useEffect, useState, type ReactElement } from 'react';
import { useInternet } from '../useInternet';
import type { McpJsonCheck, McpStatus, SkillsStatus } from '../lmzh';

type SwitchT = (p: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) => ReactElement;

const cleanErr = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** A skill's files, read only: the list on the left, the chosen file's text on the right. */
function SkillViewer({ id, onClose, onDuplicate }: { id: string; onClose: () => void; onDuplicate: (id: string) => void }) {
  const [info, setInfo] = useState<{ name: string; builtIn: boolean; files: { path: string; size: number; text: boolean }[] } | null>(null);
  const [file, setFile] = useState('SKILL.md');
  const [text, setText] = useState('');
  useEffect(() => { window.lmzh.skills.files(id).then(setInfo).catch(() => onClose()); }, [id, onClose]);
  useEffect(() => {
    const f = info?.files.find((x) => x.path === file);
    if (!f) return;
    if (!f.text) { setText('LMZH shows text files only. Open the folder to see this one.'); return; }
    let live = true;
    window.lmzh.skills.fileText(id, file).then((t) => { if (live) setText(t); }).catch((e) => { if (live) setText(cleanErr(e)); });
    return () => { live = false; };
  }, [id, file, info]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  if (!info) return null;
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="skill-viewer" role="dialog" aria-modal="true" aria-label={`The skill ${info.name}`}>
        <header className="skill-viewer-head">
          <h2>{info.name}</h2>
          <span className="faint">{info.builtIn ? 'Built into LMZH: read only here' : 'Your skill: edit it in its folder'}</span>
          <div className="skill-viewer-actions">
            {info.builtIn && <button className="btn" onClick={() => onDuplicate(id)}>Duplicate to edit</button>}
            <button className="btn" onClick={() => window.lmzh.skills.reveal(id)}>Open in folder</button>
            <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
          </div>
        </header>
        <div className="skill-viewer-body">
          <nav className="skill-files" aria-label="Files">
            {info.files.map((f) => (
              <button key={f.path} className={`side-item ${f.path === file ? 'active' : ''}`} onClick={() => setFile(f.path)} title={`${f.path} (${Math.max(1, Math.round(f.size / 1024))} KB)`}>
                <span>{f.path}</span>
              </button>
            ))}
          </nav>
          <pre className="skill-file-text">{text}</pre>
        </div>
      </div>
    </div>
  );
}

export function SkillsCard({ Switch }: { Switch: SwitchT }) {
  const [st, setSt] = useState<SkillsStatus | null>(null);
  const [note, setNote] = useState('');
  const [viewing, setViewing] = useState('');
  const [working, setWorking] = useState(false);
  const duplicate = async (id: string) => {
    if (working) return;
    setWorking(true);
    try {
      const r = await window.lmzh.skills.duplicate(id);
      setSt(r); setViewing(r.id);
      setNote(`Made "${r.added}", your own copy (in use; the built-in one is turned off). Open in folder to edit it.`);
    } catch (e) { setNote(cleanErr(e)); } finally { setWorking(false); }
  };
  useEffect(() => { window.lmzh.skills.status().then(setSt); }, []);
  if (!st) return null;
  const add = async () => {
    if (working) return;
    setWorking(true);
    setNote('');
    try {
      const r = await window.lmzh.skills.add();
      setSt(r);
      if (r.added) {
        setNote(!r.scan ? `Added "${r.added}" (not scanned: the scanner is off).`
          : r.scan.verdict === 'SAFE' ? `Added "${r.added}". NVIDIA skill scanner found no problems.`
            : `Added "${r.added}" after the scanner's warning.`);
      } else if (r.scan) setNote('Not added.');
    } catch (e) { setNote(cleanErr(e)); } finally { setWorking(false); }
  };
  const mine = st.skills.filter((s) => !s.builtIn);
  // Built-in skills: skill-maker first (it makes the others), then by name.
  const examples = st.skills.filter((s) => s.builtIn).sort((a, b) => (a.name === 'skill-maker' ? -1 : b.name === 'skill-maker' ? 1 : a.name.localeCompare(b.name)));
  return (
    <div className="card skills-card" id="setting-skills">
      <div className="row">
        <div className="row-text">
          <div className="row-title">Skills</div>
          <div className="row-sub">
            A skill is a folder of written instructions (a SKILL.md file, the open Agent Skills format) for a particular task. The model
            only sees each skill's name and description, and reads a skill when a request matches it. Skills are text: nothing in them runs.
          </div>
          <div className="row-sub skills-note">
            Any SKILL.md skill can be added here.
          </div>
        </div>
        <Switch on={st.on} label="Skills" onChange={async (v) => setSt(await window.lmzh.skills.set({ on: v }))} />
      </div>
      {st.on && (
        <>
          <div className="skill-list">
            {mine.length === 0 && <div className="row-sub">No skills added yet.</div>}
            {mine.map((s) => (
              <div className="skill-row" key={s.id}>
                <div className="row-text"><div className="row-title">{s.name}</div><div className="row-sub">{s.description}</div></div>
                <button className="btn" onClick={() => setViewing(s.id)}>View</button>
                <Switch on={s.enabled} label={`Use ${s.name}`} onChange={async (v) => setSt(await window.lmzh.skills.set({ id: s.id, enabled: v }))} />
                <ConfirmButton label="Remove" ask="Delete its folder?" onConfirm={async () => setSt(await window.lmzh.skills.remove(s.id))} />
              </div>
            ))}
          </div>
          <div className="row-actions"><button className="btn" disabled={working} onClick={add}>Add a skill folder…</button>{note && <span className="row-sub">{note}</span>}</div>
          <div className="sub-head">Built-in skills</div>
          <div className="skill-list">
            {examples.map((s) => (
              <div className="skill-row" key={s.id}>
                <div className="row-text"><div className="row-title">{s.name}</div><div className="row-sub">{s.description}</div></div>
                <button className="btn" onClick={() => setViewing(s.id)}>View</button>
                <Switch on={s.enabled} label={`Use ${s.name}`} onChange={async (v) => setSt(await window.lmzh.skills.set({ id: s.id, enabled: v }))} />
              </div>
            ))}
          </div>
        </>
      )}
      {viewing && <SkillViewer id={viewing} onClose={() => setViewing('')} onDuplicate={duplicate} />}
    </div>
  );
}

/** NVIDIA skill scanner: checks every skill and tool server before it is added. On by default. */
export function ScannerCard({ Switch }: { Switch: SwitchT }) {
  const [st, setSt] = useState<{ on: boolean; installed: boolean } | null>(null);
  useEffect(() => { window.lmzh.scanner.status().then(setSt); }, []);
  if (!st) return null;
  return (
    <div className="card" id="setting-scanner">
      <div className="row">
        <div className="row-text">
          <div className="row-title">NVIDIA skill scanner</div>
          <div className="row-sub">
            {!st.installed ? 'Not found in this copy of LMZH, so skills and tools are added without a check.'
              : st.on ? 'On. Every skill and tool server you add is checked first for unsafe instructions and code, on this PC and offline (NVIDIA SkillSpector). If it finds something, you decide.'
                : 'Off. Skills and tools are added without a check.'}
          </div>
        </div>
        <Switch on={st.on && st.installed} disabled={!st.installed} label="NVIDIA skill scanner" onChange={async (v) => setSt(await window.lmzh.scanner.set(v))} />
      </div>
    </div>
  );
}

const STATE_TEXT: Record<string, string> ={ off: 'Off', starting: 'Starting…', ready: 'Ready', error: 'Not working' };

const RUNTIME_NAME: Record<string, string> = { node: 'Node.js', python: 'Python', uv: 'uv (with its own Python)' };

// Starts by downloading its parts: the same check as the main process's (runtimes.downloadsItself).
function downloadsItself(command: string, args: string): boolean {
  const c = command.trim().replace(/^"|"$/g, '').toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
  const a = args.trim().toLowerCase().split(/\s+/);
  return ['npx', 'uvx', 'pipx', 'bunx'].includes(c) || (c === 'npm' && (a[0] === 'exec' || a[0] === 'x')) || (c === 'uv' && a[0] === 'tool' && a[1] === 'run');
}
const DOWNLOAD_NOTE = 'This tool needs to download its parts once. Turn on Internet access to install it; after that it can run offline if you choose "Run while offline".';

/**
 * "Edit as JSON": every tool server in the .mcp.json format. The text is checked as it is typed; Save
 * changes only what differs, and each new or changed server is scanned and asked about like Add.
 */
function McpJsonEditor({ onDone }: { onDone: (st: McpStatus | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [check, setCheck] = useState<McpJsonCheck | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState('');
  useEffect(() => { window.lmzh.mcp.json().then(setText); }, []);
  useEffect(() => {
    if (text === null) return;
    const t = setTimeout(() => { window.lmzh.mcp.checkJson(text).then(setCheck).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [text]);
  if (text === null) return null;
  const save = async () => {
    if (saving || !check?.ok) return;
    setSaving(true);
    setResult('');
    try {
      const r = await window.lmzh.mcp.saveJson(text);
      if (r.errors?.length) { setCheck({ ok: false, errors: r.errors, servers: [] }); return; }
      const s = r.summary;
      const parts = s ? [s.added.length && `added ${s.added.join(', ')}`, s.changed.length && `checked again ${s.changed.join(', ')}`,
        s.removed.length && `removed ${s.removed.join(', ')}`].filter(Boolean) : [];
      if (s?.notAdded.length) { setResult(`Not saved: ${s.notAdded.join('; ')}.${parts.length ? ` Also ${parts.join('; ')}.` : ''}`); window.lmzh.mcp.json().then(setText); return; }
      onDone(r);
    } catch (e) { setResult(cleanErr(e)); } finally { setSaving(false); }
  };
  return (
    <div className="mcp-json">
      <div className="row-sub">The same format as a .mcp.json file. Only programs on this PC: "command", "args" and "disabled". Each new or changed tool server is checked by the scanner and asked about, as with Add.</div>
      <textarea className="mono" spellCheck={false} aria-label="Tool servers as JSON" value={text} onChange={(e) => setText(e.target.value)} />
      {check && (check.ok
        ? <div className="check-ok">{check.servers.length === 1 ? '1 tool server.' : `${check.servers.length} tool servers.`} Looks right.</div>
        : <ul className="check-errors">{check.errors.slice(0, 6).map((x) => <li key={x}>{x}</li>)}</ul>)}
      {result && <div className="note error">{result}</div>}
      <div className="row-actions">
        <button className="btn primary" disabled={saving || !check?.ok} onClick={save}>{saving ? 'Checking…' : 'Save'}</button>
        <button className="btn" disabled={saving} onClick={() => onDone(null)}>Cancel</button>
      </div>
    </div>
  );
}

export function ToolsCard({ Switch }: { Switch: SwitchT }) {
  const [st, setSt] = useState<McpStatus | null>(null);
  const [form, setForm] = useState({ name: '', command: '', args: '' });
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  const [adding2, setAdding2] = useState(false); // an add (with its scan) is running
  const [editing, setEditing] = useState(false); // "Edit as JSON" is open
  const net = useInternet();
  // Whether LMZH's firewall rules are in place, so the rows only say "blocked" when it is true.
  const [blocked, setBlocked] = useState(false);
  useEffect(() => { window.lmzh.mcp.status().then(setSt); return window.lmzh.mcp.onChange(setSt); }, []);
  useEffect(() => { window.lmzh.firewall.status().then((f) => setBlocked(f.enforced)).catch(() => setBlocked(false)); }, [net.on]);
  if (!st) return null;
  const add = async () => {
    if (adding2) return;
    setAdding2(true);
    setErr('');
    try {
      const r = await window.lmzh.mcp.add(form);
      setSt(r);
      if ((r as { cancelled?: boolean }).cancelled) { setErr('Not added: you chose Cancel after the scan.'); return; }
      setForm({ name: '', command: '', args: '' }); setAdding(false);
    } catch (e) { setErr(cleanErr(e)); } finally { setAdding2(false); }
  };
  // A switch or option that fails shows why, instead of nothing.
  const change = async (p: Parameters<typeof window.lmzh.mcp.set>[0]) => {
    setErr('');
    try { setSt(await window.lmzh.mcp.set(p)); } catch (e) { setErr(cleanErr(e)); }
  };
  return (
    <div className="card tools-card" id="setting-tools">
      <div className="row">
        <div className="row-text">
          <div className="row-title">Tools (MCP servers)</div>
          <div className="row-sub">
            A tool server is a program on this PC that offers tools to the model, using the open Model Context Protocol (MCP). Before
            the model uses any tool, the chat asks you: Allow this once, Always allow this tool in this chat, or Don't allow.
          </div>
        </div>
        <Switch on={st.on} label="Tools" onChange={(v) => change({ on: v })} />
      </div>
      {st.on && (
        <>
          <div className="skill-list">
            {st.servers.length === 0 && <div className="row-sub">No tool servers added yet.</div>}
            {st.servers.map((s) => (
              <div className="skill-row" key={s.id}>
                <div className="row-text">
                  <div className="row-title">{s.name} <span className={`chip mcp-${s.state}`}>{STATE_TEXT[s.state]}</span></div>
                  <div className="row-sub mono">{[s.command, ...s.args].join(' ')}</div>
                  {s.runtime === 'lmzh'
                    ? <div className="row-sub">Runs with LMZH's own {RUNTIME_NAME[s.kind]}{blocked
                      ? ', which Windows Firewall blocks from the internet while Internet access is off.'
                      : '. Windows Firewall blocks it while Internet access is off once LMZH\'s rules are set up (Privacy).'}</div>
                    : <div className="row-sub tools-own-note">Runs a program from your PC, so Windows Firewall would not block it{s.allowOffline ? ' while it runs offline: it is only asked to stay offline' : ''}.</div>}
                  {s.offline && <div className="row-sub tools-own-note">Turn on Internet access to use this tool.</div>}
                  {!s.offline && !net.on && s.online && <div className="row-sub tools-own-note">It seems to use the internet, so it may not work while Internet access is off.</div>}
                  {!s.offline && !net.on && s.downloads && s.state !== 'ready' && <div className="row-sub tools-own-note">{DOWNLOAD_NOTE}</div>}
                  {!net.on && s.allowOffline && s.enabled && (
                    <div className="row-sub tools-own-note">Runs while offline by your choice, so it could still reach the internet in some way.</div>
                  )}
                  {((!net.on && s.enabled) || s.allowOffline) && (
                    <label className="fit-check">
                      <input type="checkbox" checked={s.allowOffline} onChange={(e) => change({ id: s.id, allowOffline: e.target.checked })} />
                      Run while offline (asks first: it could still reach the internet in some way)
                    </label>
                  )}
                  {s.kind && (
                    <label className="fit-check" title="Your PC's own programs are not blocked by Windows Firewall: they are only asked to stay offline.">
                      <input type="checkbox" checked={s.ownRuntime} onChange={(e) => change({ id: s.id, ownRuntime: e.target.checked })} />
                      Use my PC's own Node/Python
                    </label>
                  )}
                  {s.state === 'ready' && <div className="row-sub">{s.tools.length ? `Tools: ${s.tools.map((t) => t.name).join(', ')}` : 'It offers no tools.'}</div>}
                  {s.state === 'error' && <div className="row-sub error-text">{s.error}</div>}
                </div>
                <Switch on={s.enabled} label={`Use ${s.name}`} onChange={(v) => change({ id: s.id, enabled: v })} />
                <ConfirmButton label="Remove" ask="Remove it?" onConfirm={async () => setSt(await window.lmzh.mcp.remove(s.id))} />
              </div>
            ))}
          </div>
          {adding ? (
            <div className="mcp-form">
              <input className="text-input" placeholder="Name, for example Notes" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input className="text-input mono" placeholder="Program, for example npx or C:\Tools\server.exe" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
              <input className="text-input mono" placeholder='Arguments, for example -y some-mcp-server "C:\My notes"' value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} />
              {!net.on && downloadsItself(form.command, form.args) && <div className="row-sub tools-own-note">{DOWNLOAD_NOTE}</div>}
              <div className="row-actions">
                <button className="btn primary" disabled={adding2 || !form.name.trim() || !form.command.trim()} onClick={add}>{adding2 ? 'Checking…' : 'Add and start'}</button>
                <button className="btn" onClick={() => { setAdding(false); setErr(''); }}>Cancel</button>
              </div>
              {err && <div className="note error">{err}</div>}
            </div>
          ) : editing ? (
            <McpJsonEditor onDone={(next) => { if (next) setSt(next); setEditing(false); }} />
          ) : (
            <div className="row-actions">
              <button className="btn" onClick={() => setAdding(true)}>Add a tool server…</button>
              <button className="btn" onClick={() => setEditing(true)}>Edit as JSON</button>
            </div>
          )}
          <div className="row-sub tools-warning">
            Only add tool servers you trust. A tool server is its own program: the scanner checks how it starts and the tools it
            offers, not the program's own code. While Internet access is off, tool servers don't run,
            because LMZH can't fully seal another maker's program yet (a fully sealed offline mode for tools is being worked on).
            You can choose "Run while offline" for one you trust, after a warning. One that starts with node, npx, npm, python, uv or
            uvx runs with LMZH's own Node.js, Python or uv, which Windows Firewall blocks while Internet access is off (once LMZH's
            firewall rules are set up, see Privacy); uv keeps the Python tools it installs in LMZH's own folder. While offline, every
            tool server is also asked to use no proxy and to keep npm, pip, uv and Hugging Face offline. A server that downloads
            itself when it starts (like npx or uvx) needs Internet access on the first time.
          </div>
        </>
      )}
    </div>
  );
}
