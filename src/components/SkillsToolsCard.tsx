// Settings › Skills and tools: skills (the open Agent Skills format) and tools from MCP servers
// (the open Model Context Protocol). Both are on, but nothing happens until the user adds a skill
// or a tool server (or turns on one of LMZH's own example skills). Every tool use is asked in the chat.
import { useEffect, useState, type ReactElement } from 'react';
import type { McpStatus, SkillsStatus } from '../lmzh';

type SwitchT = (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactElement;

const cleanErr = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function SkillsCard({ Switch }: { Switch: SwitchT }) {
  const [st, setSt] = useState<SkillsStatus | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { window.lmzh.skills.status().then(setSt); }, []);
  if (!st) return null;
  const add = async () => {
    setNote('');
    try {
      const r = await window.lmzh.skills.add();
      setSt(r);
      if (r.added) {
        setNote(!r.scan ? `Added "${r.added}" (not scanned: the scanner is off).`
          : r.scan.verdict === 'SAFE' ? `Added "${r.added}". NVIDIA skill scanner found no problems.`
            : `Added "${r.added}" after the scanner's warning.`);
      } else if (r.scan) setNote('Not added.');
    } catch (e) { setNote(cleanErr(e)); }
  };
  const mine = st.skills.filter((s) => !s.builtIn);
  const examples = st.skills.filter((s) => s.builtIn);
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
                <Switch on={s.enabled} label={`Use ${s.name}`} onChange={async (v) => setSt(await window.lmzh.skills.set({ id: s.id, enabled: v }))} />
                <button className="btn" onClick={async () => setSt(await window.lmzh.skills.remove(s.id))}>Remove</button>
              </div>
            ))}
          </div>
          <div className="row-actions"><button className="btn" onClick={add}>Add a skill folder…</button>{note && <span className="row-sub">{note}</span>}</div>
          <div className="sub-head">LMZH's example skills (off until you turn them on)</div>
          <div className="skill-list">
            {examples.map((s) => (
              <div className="skill-row" key={s.id}>
                <div className="row-text"><div className="row-title">{s.name}</div><div className="row-sub">{s.description}</div></div>
                <Switch on={s.enabled} label={`Use ${s.name}`} onChange={async (v) => setSt(await window.lmzh.skills.set({ id: s.id, enabled: v }))} />
              </div>
            ))}
          </div>
        </>
      )}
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
        <Switch on={st.on && st.installed} label="NVIDIA skill scanner" onChange={async (v) => setSt(await window.lmzh.scanner.set(v))} />
      </div>
    </div>
  );
}

const STATE_TEXT: Record<string, string> ={ off: 'Off', starting: 'Starting…', ready: 'Ready', error: 'Not working' };

export function ToolsCard({ Switch }: { Switch: SwitchT }) {
  const [st, setSt] = useState<McpStatus | null>(null);
  const [form, setForm] = useState({ name: '', command: '', args: '' });
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { window.lmzh.mcp.status().then(setSt); return window.lmzh.mcp.onChange(setSt); }, []);
  if (!st) return null;
  const add = async () => {
    setErr('');
    try { setSt(await window.lmzh.mcp.add(form)); setForm({ name: '', command: '', args: '' }); setAdding(false); } catch (e) { setErr(cleanErr(e)); }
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
        <Switch on={st.on} label="Tools" onChange={async (v) => setSt(await window.lmzh.mcp.set({ on: v }))} />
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
                  {s.state === 'ready' && <div className="row-sub">{s.tools.length ? `Tools: ${s.tools.map((t) => t.name).join(', ')}` : 'It offers no tools.'}</div>}
                  {s.state === 'error' && <div className="row-sub error-text">{s.error}</div>}
                </div>
                <Switch on={s.enabled} label={`Use ${s.name}`} onChange={async (v) => setSt(await window.lmzh.mcp.set({ id: s.id, enabled: v }))} />
                <button className="btn" onClick={async () => setSt(await window.lmzh.mcp.remove(s.id))}>Remove</button>
              </div>
            ))}
          </div>
          {adding ? (
            <div className="mcp-form">
              <input className="text-input" placeholder="Name, for example Notes" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <input className="text-input mono" placeholder="Program, for example npx or C:\Tools\server.exe" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
              <input className="text-input mono" placeholder="Arguments, for example -y some-mcp-server C:\My notes" value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} />
              <div className="row-actions">
                <button className="btn primary" disabled={!form.name.trim() || !form.command.trim()} onClick={add}>Add and start</button>
                <button className="btn" onClick={() => { setAdding(false); setErr(''); }}>Cancel</button>
              </div>
              {err && <div className="note error">{err}</div>}
            </div>
          ) : <div className="row-actions"><button className="btn" onClick={() => setAdding(true)}>Add a tool server…</button></div>}
          <div className="row-sub tools-warning">
            Only add tool servers you trust. A tool server is its own program: LMZH's Internet access setting covers LMZH, not what
            another program does, so a tool server could go online by itself. If a server downloads itself when it starts (like npx),
            it needs the internet the first time.
          </div>
        </>
      )}
    </div>
  );
}
