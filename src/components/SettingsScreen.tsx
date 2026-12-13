import { SpillRow } from '../models/SpillSwitch';
import { ConfirmButton } from './ConfirmButton';
import { IdleRow } from '../models/IdleRow';
import { Select } from './Select';
import { version } from '../../package.json';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { applyTheme, savedTheme, type ThemeChoice } from '../theme';
import { useInternet } from '../useInternet';
import { BUILT_IN_STYLES, type PrefsApi } from '../prefs';
import type { ChatFont, ChatStyle, DesktopStatus } from '../lmzh';
import { IconImage, IconCube, IconHelp, IconMonitor, IconPalette, IconPen, IconSearch, IconShield, IconSliders, IconUser, IconX } from './Icons';
import { ScannerCard } from './SkillsToolsCard';
import { CodeRunnerCard } from './CodeRunnerCard';
import { AutoSwitchCard } from '../models/AutoSwitchCard';
import { PrivacyCard } from './PrivacyCard';
import { PowerPriceRow } from '../models/PowerCard';
import { HelperCard } from '../models/HelperCard';
import { SidebarCard } from './SidebarCard';
import { ImagesSettings } from '../images/ImagesSettings';
import { ChatLookCard, ChatOptionsCard, ModelOptsCard } from './ChatOptionsCards';
import { AdvancedCard, SidebarMeterRow } from './AdvancedCards';
import { ClearDataCard } from './ClearDataCard';
import { SpeechCard } from './SpeechCard';
import { HelpCard } from './HelpCard';
import { AllowedToolsCard } from './AllowedToolsCard';
import { HardwareCard } from '../models/HardwareCard';
import { DocSearchRow } from '../models/DocSearchRow';
import { EnginesFold } from '../models/EnginesFold';

const FONTS: { id: ChatFont; label: string }[] = [
  { id: 'default', label: 'Default' }, { id: 'sans', label: 'Inter' },
  { id: 'system', label: 'System' }, { id: 'dyslexic', label: 'Dyslexia-friendly' },
];

/** A text field saved when it loses focus (the profile fields). */
function SavedField({ value, onSave, multiline, placeholder, label }: {
  value: string; onSave: (v: string) => void; multiline?: boolean; placeholder: string; label: string;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const save = () => { if (v !== value) onSave(v); };
  // Closing Settings (Escape, a click outside) removes the field without a blur: save what was typed then too.
  const latest = useRef({ v, value, onSave });
  latest.current = { v, value, onSave };
  useEffect(() => () => { const l = latest.current; if (l.v !== l.value) l.onSave(l.v); }, []);
  return multiline
    ? <textarea className="prompt-box" rows={4} aria-label={label} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={save} />
    : <input className="text-input" aria-label={label} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={save} />;
}

function StyleEditor({ start, onSave, onCancel }: { start: ChatStyle | null; onSave: (s: ChatStyle) => void; onCancel: () => void }) {
  const [name, setName] = useState(start?.name ?? '');
  const [text, setText] = useState(start?.instructions ?? '');
  return (
    <div className="style-editor">
      <input className="text-input" placeholder="Style name, e.g. Friendly coach" value={name} onChange={(e) => setName(e.target.value)} aria-label="Style name" />
      <textarea className="prompt-box" rows={4} placeholder="How replies should be written, e.g. Warm and encouraging, with one practical next step at the end."
        value={text} onChange={(e) => setText(e.target.value)} aria-label="Style instructions" />
      <div className="edit-actions">
        <button className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn primary" disabled={!name.trim() || !text.trim()}
          onClick={() => onSave({ id: start?.id ?? '', name: name.trim(), instructions: text.trim() })}>Save style</button>
      </div>
    </div>
  );
}

const CHOICES: { id: ThemeChoice; label: string }[] = [
  { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'Match Windows' },
];

export function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}><span /></button>;
}

/** One line: a title and a grey description on the left, the control on the right. */
function Row({ title, sub, children }: { title: string; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div><div className="row-title">{title}</div><div className="row-sub">{sub}</div></div>
      {children}
    </div>
  );
}

/** Allow files reading: off by default; when on, each chat asks before LMZH reads a file. */
function FilesReadingCard() {
  const [on, setOn] = useState(false);
  useEffect(() => { window.lmzh.files.status().then((s) => setOn(s.on)); }, []);
  return (
    <div className="card" id="setting-files-reading">
      <Row title="Allow files reading" sub={on
        ? 'On. When a message names a file or folder on this PC, the chat asks you first: Allow this once, or Always allow in this chat. Other chats ask for themselves.'
        : 'Off. LMZH never opens files on your PC from a chat. Turn it on to let it read files and folders you name, after asking you in the chat.'}>
        <Switch on={on} label="Allow files reading" onChange={async (v) => setOn((await window.lmzh.files.set(v)).on)} />
      </Row>
    </div>
  );
}

/** Desktop touches. */
function DesktopCard({ onShortcuts }: { onShortcuts: () => void }) {
  const [d, setD] = useState<DesktopStatus | null>(null);
  useEffect(() => { window.lmzh.desktop.status().then(setD); }, []);
  if (!d) return null;
  const set = async (patch: Partial<DesktopStatus>) => setD(await window.lmzh.desktop.set(patch));
  const zoom = Math.round(Math.pow(1.2, d.zoom) * 100);
  return (
    <section className="card desktop-card">
      <Row title="Open at login" sub="Start LMZH when you sign in to Windows.">
        <Switch on={d.startAtLogin} label="Open at login" onChange={(v) => set({ startAtLogin: v })} />
      </Row>
      <Row title="Quick entry" sub={d.quickFailed ? `${d.quickKey} is already used by another program, so quick entry is off. Close that program or change its key, then turn this on again.` : `Press ${d.quickKey} anywhere in Windows to open a new chat.`}>
        <Switch on={d.quickEntry} label="Quick entry" onChange={(v) => set({ quickEntry: v })} />
      </Row>
      <Row title="System tray" sub="Keep LMZH running next to the clock when you close the window. Quit from the tray icon.">
        <Switch on={d.closeToTray} label="Keep running in the tray" onChange={(v) => set({ closeToTray: v })} />
      </Row>
      <Row title="Keyboard shortcuts" sub="See every shortcut. Ctrl+/ shows them anywhere.">
        <button className="btn" onClick={onShortcuts}>Show</button>
      </Row>
      <Row title="Zoom" sub="How big LMZH looks. Ctrl+= bigger, Ctrl+- smaller, Ctrl+0 back to 100%.">
        {(() => {
          const opts = [80, 90, 100, 110, 125, 150, 175].map((p) => ({ value: Math.log(p / 100) / Math.log(1.2), label: `${p}%` }));
          const near = opts.reduce((a, b) => (Math.abs(b.value - d.zoom) < Math.abs(a.value - d.zoom) ? b : a)).value;
          return <Select label="Zoom" value={near} onChange={(z) => set({ zoom: z })} display={`${zoom}%`} options={opts} />;
        })()}
      </Row>
    </section>
  );
}

const SECTIONS = [
  { id: 'general', label: 'General', icon: <IconUser />, words: 'profile name call you personal preferences spelling spell check checker red line underline suggestions typos mistakes misspelled chat options send enter shift ctrl+r retry double-click edit rename automatic chat names titles token count chat list order sort advanced mode developer options debug info presets load settings speech to text microphone voice dictation whisper' },
  { id: 'appearance', label: 'Appearance', icon: <IconPalette />, words: 'theme colours colors light dark windows chat font dyslexia serif sans sidebar tabs menu order hide show places chat look bubbles plain full width text size weight reply info speed plain text markdown thoughts thinking fade sidebar side left right processor memory meter cpu ram' },
  { id: 'styles', label: 'Styles', icon: <IconPen />, words: 'style normal concise explanatory formal create writing' },
  { id: 'models', label: 'Models', icon: <IconCube />, words: 'auto model switch quick strong helper ai power heat energy electricity price cost idle unload free graphics spill spilling ram system memory graphics vram picture size limit pixels context length new models safety check load anyway alt file names hardware processor cpu avx avx2 arm x86 ram vram graphics card gpu meter copy hardware info reset document search embeddings rag long files conversation memory kv cache offload engines engine version update check for updates cuda 12 13 vulkan rocm sycl remove unused log level llama.cpp' },
  { id: 'images', label: 'Images', icon: <IconImage />, words: 'images pictures picture engine stable diffusion keep loaded prompt inside file ai generated mark label delete pictures folder unload beta' },
  { id: 'skills', label: 'Skills', icon: <IconSliders />, words: 'skills tools code runner javascript run code sandbox scanner nvidia skillspector check skills mcp servers tools you allowed always allow' },
  { id: 'desktop', label: 'Desktop app', icon: <IconMonitor />, words: 'login startup quick entry hotkey tray zoom keyboard shortcuts' },
  { id: 'privacy', label: 'Privacy', icon: <IconShield />, words: 'internet access offline online connections export data backup proof check network traffic seal allow files reading folders recently deleted chats bin trash restore delete forever clear data delete all chats clear all memories forget name preferences always allow permissions tools you allowed take back' },
  { id: 'help', label: 'Help', icon: <IconHelp />, words: 'report a problem bug issue github version about support check for updates lmzh update stable beta channel logs folder data folder path' },
] as const;
type SectionId = typeof SECTIONS[number]['id'];

/** Settings, a window over the app: a menu on the left (with search), the rows on the right. */
export type SettingsSection = typeof SECTIONS[number]['id'];

export function SettingsScreen({ prefs, onShortcuts, onClose, start, onReport, focus, onChatsChanged, onOpenSkills }: { prefs: PrefsApi; onShortcuts: () => void; onClose: () => void; start?: SettingsSection; onReport?: () => void; focus?: { sel: string; n: number } | null; onChatsChanged?: () => void; onOpenSkills?: () => void }) {
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme());
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<SectionId>(start ?? 'general');
  const [exported, setExported] = useState('');
  const net = useInternet();
  const p = prefs.prefs;
  const [editing, setEditing] = useState<ChatStyle | 'new' | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const saveStyle = (st: ChatStyle) => {
    if (!st.id && p.styles.length >= 30) return; // the Create button is off at 30
    const styles = st.id ? p.styles.map((x) => (x.id === st.id ? st : x)) : [...p.styles, st];
    prefs.set({ styles });
    setEditing(null);
  };
  const removeStyle = (id: string) => prefs.set({ styles: p.styles.filter((x) => x.id !== id), ...(p.style === id ? { style: 'normal' } : {}) });

  useEffect(() => { applyTheme(theme); }, [theme]);
  // Opened at one section (a "here" link, the model menu): that tab is the one shown.
  useEffect(() => { if (start) go(start); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link that points at one setting: it comes into view and is lit for a moment, in the same soft
  // colour as the sidebar's chosen item, then fades. Links inside Settings ask for it too (`flashAt`).
  const [localFocus, setLocalFocus] = useState<{ sel: string; n: number } | null>(null);
  const target = localFocus && (!focus || localFocus.n > focus.n) ? localFocus : focus;
  useEffect(() => {
    if (!target) return;
    let off = 0;
    const t = setTimeout(() => {
      const el = content.current?.querySelector(target.sel);
      const row = (el?.closest('.row, .setting') ?? el) as HTMLElement | null;
      if (!row) return;
      row.scrollIntoView({ block: 'center' });
      row.classList.remove('setting-flash');
      void row.offsetWidth; // the same link again starts it over
      row.classList.add('setting-flash');
      off = window.setTimeout(() => row.classList.remove('setting-flash'), 2600);
    }, 140);
    return () => { clearTimeout(t); clearTimeout(off); };
  }, [target]);
  // Escape closes Settings, unless the shortcut list is open on top of it.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.dialog.shortcuts')) return;
      // An open menu, or a search with text, uses Escape itself (closes the menu, clears the search).
      if (document.querySelector('.settings-modal .select-menu, .settings-modal .menu')) return;
      const t = e.target;
      if (t instanceof HTMLInputElement && t.closest('.settings-search') && t.value) return;
      e.stopPropagation(); onClose();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  // Real tabs: only the chosen section shows. While searching, every section that matches shows.
  const matches = (id: SectionId) => {
    const s = SECTIONS.find((x) => x.id === id)!;
    return `${s.label} ${s.words}`.toLowerCase().includes(q);
  };
  const shown = (id: SectionId) => (q ? matches(id) : id === current);
  const go = (id: SectionId) => {
    setQuery('');
    setCurrent(id);
    content.current?.scrollTo({ top: 0 });
  };
  // Every "turn on Internet access" link: Privacy opens, and the switch comes into view and glows.
  const goInternet = () => { go('privacy'); setLocalFocus({ sel: '.internet-toggle', n: Date.now() }); };
  const [exporting, setExporting] = useState(false);
  const doExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const r = await window.lmzh.exportData();
      setExported(r.saved ? `Saved ${r.chats} chats and ${r.projects} projects to ${r.file}` : '');
    } catch (e) { setExported(`Not saved: ${String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`); } finally { setExporting(false); }
  };
  const none = SECTIONS.every((s) => !shown(s.id));

  return (
    <div className="dialog-backdrop settings-backdrop" onMouseDown={onClose}>
      <div className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings" onMouseDown={(e) => e.stopPropagation()}>
        <header className="settings-head">
          <h2>Settings</h2>
          <button className="icon-btn" onClick={onClose} title="Close (Esc)" aria-label="Close settings"><IconX /></button>
        </header>
        <div className="settings-body">
          <nav className="settings-nav" aria-label="Settings sections">
            <label className="settings-search">
              <IconSearch />
              <input placeholder="Search" aria-label="Search settings" value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
            </label>
            <div role="tablist" aria-orientation="vertical" aria-label="Settings sections">
              {SECTIONS.filter((s) => !q || matches(s.id)).map((s, i) => (
                <div key={s.id}>
                  {s.id === 'desktop' && i > 0 && <div className="settings-nav-sep" />}
                  <button role="tab" aria-selected={!q && current === s.id} aria-controls={`settings-${s.id}`}
                    className={`side-item ${!q && current === s.id ? 'active' : ''}`} onClick={() => go(s.id)}>{s.icon}<span>{s.label}</span></button>
                </div>
              ))}
            </div>
          </nav>

          <div className="settings-content" ref={content} role="tabpanel">
            {none && <div className="settings-empty">No settings match “{query}”.</div>}

            {shown('general') && (
              <section className="settings-section" id="settings-general">
                <h3>General</h3>
                <div className="card">
                  <div className="setting">
                    <span className="setting-name">What should LMZH call you?</span>
                    <SavedField label="Your name" value={p.name} placeholder="Your name" onSave={(v) => prefs.set({ name: v })} />
                  </div>
                  <div className="setting">
                    <span className="setting-name">Personal preferences</span>
                    <span className="row-sub">What every reply should keep in mind.</span>
                    <SavedField label="Personal preferences" multiline value={p.preferences}
                      placeholder="For example: I'm learning to code, so explain new words. I prefer short answers with examples."
                      onSave={(v) => prefs.set({ preferences: v })} />
                  </div>
                </div>
                <div className="card">
                  <Row title="Understand spelling mistakes" sub={p.typoHelp
                    ? 'On. Every chat tells the model you may misspell words, so it reads "resturant" as restaurant instead of getting stuck on the word.'
                    : 'Off. Models read your words exactly as typed.'}>
                    <Switch on={p.typoHelp} label="Understand spelling mistakes" onChange={(v) => prefs.set({ typoHelp: v })} />
                  </Row>
                  <Row title="Check spelling" sub={p.spellCheck
                    ? 'On. A red line marks a misspelled word in the message box; right-click it for suggestions. Uses the spell checker built into your system (on Linux, the English dictionary that comes with LMZH), so nothing is downloaded.'
                    : 'Off. No red lines under misspelled words.'}>
                    <Switch on={p.spellCheck} label="Check spelling" onChange={(v) => prefs.set({ spellCheck: v })} />
                  </Row>
                </div>
                <ChatOptionsCard prefs={prefs} Switch={Switch} open={!!q} />
                <SpeechCard onPrivacy={goInternet} />
                <AdvancedCard prefs={prefs} Switch={Switch} />
              </section>
            )}

            {shown('appearance') && (
              <section className="settings-section" id="settings-appearance">
                <h3>Appearance</h3>
                <div className="card">
                  <Row title="Colour mode" sub="Light, dark, or the same as Windows.">
                    <div className="segmented">
                      {CHOICES.map((c) => (
                        <button key={c.id} className={theme === c.id ? 'on' : ''} onClick={() => setTheme(c.id)}>{c.label}</button>
                      ))}
                    </div>
                  </Row>
                  <Row title="Chat font" sub="The letters of the conversation.">
                    <div className="segmented">
                      {FONTS.map((f) => (
                        <button key={f.id} className={p.chatFont === f.id ? 'on' : ''} onClick={() => prefs.set({ chatFont: f.id })}>{f.label}</button>
                      ))}
                    </div>
                  </Row>
                </div>
                <ChatLookCard prefs={prefs} Switch={Switch} open={!!q} />
                <SidebarCard prefs={prefs} Switch={Switch} />
                <SidebarMeterRow prefs={prefs} Switch={Switch} />
              </section>
            )}

            {shown('styles') && (
              <section className="settings-section" id="settings-styles">
                <h3>Styles</h3>
                <div className="card">
                  {BUILT_IN_STYLES.map((st) => (
                    <Row key={st.id} title={st.name} sub={st.instructions || 'Replies as the model normally writes.'}>
                      {p.style === st.id ? <span className="pill">In use</span> : <button className="btn" onClick={() => prefs.set({ style: st.id })}>Use</button>}
                    </Row>
                  ))}
                  {p.styles.map((st) => editing !== 'new' && editing?.id === st.id
                    ? <StyleEditor key={st.id} start={st} onSave={saveStyle} onCancel={() => setEditing(null)} />
                    : (
                      <Row key={st.id} title={st.name} sub={st.instructions}>
                        <div className="row-actions">
                          {p.style === st.id ? <span className="pill">In use</span> : <button className="btn" onClick={() => prefs.set({ style: st.id })}>Use</button>}
                          <button className="btn" onClick={() => setEditing(st)}>Edit</button>
                          <ConfirmButton label="Delete" ask="Delete it?" onConfirm={() => removeStyle(st.id)} />
                        </div>
                      </Row>
                    ))}
                  {editing === 'new'
                    ? <StyleEditor start={null} onSave={saveStyle} onCancel={() => setEditing(null)} />
                    : <Row title="Your own style" sub="Make one from a few lines of instructions. The style picked under the message box applies to every chat.">
                        <button className="btn" disabled={p.styles.length >= 30} title={p.styles.length >= 30 ? 'Up to 30 styles of your own: delete one to make another' : undefined} onClick={() => setEditing('new')}>Create style</button>
                      </Row>}
                </div>
              </section>
            )}

            {shown('models') && (
              <section className="settings-section" id="settings-models">
                <h3>Models</h3>
                <div className="card"><SpillRow /><IdleRow /><DocSearchRow /></div>
                <HelperCard Switch={Switch} />
                <AutoSwitchCard Switch={Switch} />
                <div className="card"><PowerPriceRow Switch={Switch} /></div>
                <ModelOptsCard prefs={prefs} open={!!q} Switch={Switch} />
                <HardwareCard Switch={Switch} open={!!q} />
                <EnginesFold open={!!q} onPrivacy={goInternet} />
              </section>
            )}

            {shown('images') && (
              <section className="settings-section" id="settings-images">
                <h3>Images <span className="beta-tag">Beta</span></h3>
                <ImagesSettings Switch={Switch} />
              </section>
            )}

            {shown('skills') && (
              <section className="settings-section" id="settings-skills">
                <h3>Skills</h3>
                <div className="card">
                  <Row title="Skills and tools" sub="Add, check and turn on skills and tool servers on the Skills page. The model uses a skill only when your message fits it, or when you type its /command.">
                    <button className="btn" onClick={() => { onClose(); onOpenSkills?.(); }}>Open the Skills page</button>
                  </Row>
                  <Row title="Tools you allowed" sub="Every &quot;Always allow&quot; you gave a tool, with its chat. Take one or all back in Privacy.">
                    <button className="btn" onClick={() => { go('privacy'); setLocalFocus({ sel: '#setting-allowed-tools', n: Date.now() }); }}>Show</button>
                  </Row>
                </div>
                <CodeRunnerCard Switch={Switch} />
                <ScannerCard Switch={Switch} />
              </section>
            )}

            {shown('desktop') && (
              <section className="settings-section" id="settings-desktop">
                <h3>Desktop app</h3>
                <DesktopCard onShortcuts={onShortcuts} />
              </section>
            )}

            {shown('privacy') && (
              <section className="settings-section" id="settings-privacy">
                <h3>Privacy</h3>
                <PrivacyCard afterFirewall={(
                  <div id="setting-internet">
                    <Row title="Internet access" sub={net.on
                      ? 'On. LMZH may connect to the internet. Turn it off to block every connection outside this PC again.'
                      : 'Off. LMZH blocks every connection outside this PC, and tool servers don\'t run (unless you chose "Run while offline" for one). Turning it on asks you to confirm first.'}>
                      <button className={`toggle internet-toggle ${net.on ? 'on' : ''}`} role="switch" aria-checked={net.on}
                        aria-label="Internet access" disabled={net.asking} onClick={() => net.change(!net.on)}><span /></button>
                    </Row>
                  </div>
                )} />
                <FilesReadingCard />
                <AllowedToolsCard />
                <ClearDataCard onChatsChanged={onChatsChanged} onPrefsChanged={() => prefs.set({})} />
                <div className="card">
                  <Row title="Export your data" sub={exported || 'All chats, projects, presets and settings in one file you keep.'}>
                    <button className="btn" disabled={exporting} onClick={doExport}>Export</button>
                  </Row>
                </div>
              </section>
            )}

            {shown('help') && (
              <section className="settings-section" id="settings-help">
                <h3>Help</h3>
                <div className="card">
                  <Row title="Report a problem" sub="Describe what went wrong. You see the whole report first, then copy or save it (offline) or send it on GitHub (needs Internet access). Also /report in a chat.">
                    <button className="btn" id="report-open" onClick={() => { onClose(); onReport?.(); }}>Report a problem</button>
                  </Row>
                  <Row title="Commands" sub="Type /help in a chat to see every command." />
                  <Row title="About" sub={`LM Manager LMZH, version ${version}. Runs AI models on this PC, offline unless you turn on Internet access. MIT license; the programs it includes keep their own licenses (THIRD_PARTY_NOTICES.txt next to the app).`} />
                </div>
                <HelpCard onPrivacy={goInternet} />
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
