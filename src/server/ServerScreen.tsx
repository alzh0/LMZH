import { useEffect, useState, type ReactNode } from 'react';
import type { EngineState, LoadedModel, ServerConfigPatch, ServerLogEntry, ServerStatus } from '../lmzh';
import { Fold } from '../components/ChatOptionsCards';
import { Select } from '../components/Select';
import { ConfirmButton } from '../components/ConfirmButton';
import { ENDPOINTS, EXAMPLES, KEY_HINT, LANGS, example, type Lang } from './apiDocs';
import { EngineLog } from './EngineLog';

function useServer() {
  const [st, setSt] = useState<ServerStatus | null>(null);
  const [log, setLog] = useState<ServerLogEntry[]>([]);
  useEffect(() => {
    window.lmzh.server.status().then(setSt);
    window.lmzh.server.log().then(setLog);
    return window.lmzh.server.on((kind, data) => {
      if (kind === 'state') setSt(data);
      else setLog((l) => [...l.slice(-199), data]);
    });
  }, []);
  return { st, log, setSt };
}

/** The models loaded now; read again whenever the engine or the server changes. */
function useLoaded(engine: EngineState, st: ServerStatus | null) {
  const [list, setList] = useState<LoadedModel[]>([]);
  useEffect(() => {
    let live = true;
    const read = () => window.lmzh.server.loaded().then((l) => { if (live) setList(l); }).catch(() => {});
    read();
    const t = setInterval(read, 4000); // models loaded alongside change without an engine event
    return () => { live = false; clearInterval(t); };
  }, [engine.status, engine.file, st?.running]);
  return [list, setList] as const;
}

function CopyField({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);
  return (
    <div className="row">
      <div className="grow">
        <div className="row-title">{label}</div>
        <div className="row-sub mono">{shown ? value : '•'.repeat(24)}</div>
      </div>
      {secret && <button className="btn" onClick={() => setShown((s) => !s)}>{shown ? 'Hide' : 'Show'}</button>}
      <button className="btn" onClick={() => window.lmzh.copy(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); })}>
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function Toggle({ on, label, onChange }: { on: boolean; label: string; onChange: (v: boolean) => void }) {
  return <button className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><span /></button>;
}

function Row({ title, sub, children }: { title: string; sub: string; children?: ReactNode }) {
  return (
    <div className="row">
      <div><div className="row-title">{title}</div><div className="row-sub">{sub}</div></div>
      {children}
    </div>
  );
}

const IDLE_OPTIONS = [5, 15, 30, 60, 120].map((m) => ({ value: m, label: m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : '2 hours' }));

/** "How to use": what each address does, and examples to copy (curl, Python, JavaScript). */
function HowTo({ base, model, needKey }: { base: string; model: string; needKey: boolean }) {
  const [lang, setLang] = useState<Lang>('curl');
  const [copied, setCopied] = useState('');
  const root = base.replace(/\/v1$/, '');
  return (
    <div className="howto">
      <div className="endpoint-list">
        {ENDPOINTS.map((e) => (
          <div className="endpoint" key={`${e.method} ${e.path}`}>
            <span className={`chip method m-${e.method.toLowerCase()}`}>{e.method}</span>
            <span className="mono">{e.path}</span>
            <span className="row-sub">{e.what}</span>
          </div>
        ))}
      </div>
      <div className="row-sub howto-note">
        Name one of your models in "model" and it loads by itself when "Load on request" is on (More options). Pictures go in as data: URLs.
        {needKey ? ` Every request needs the key. ${KEY_HINT}` : ''}
      </div>
      <div className="segmented tabs" role="tablist" aria-label="Example language">
        {LANGS.map((l) => (
          <button key={l.id} role="tab" aria-selected={lang === l.id} className={lang === l.id ? 'on' : ''} onClick={() => setLang(l.id)}>{l.label}</button>
        ))}
      </div>
      {EXAMPLES.map((x) => {
        const code = example(x.id, lang, root, model, needKey);
        return (
          <div className="example" key={x.id}>
            <div className="example-head">
              <span className="row-title">{x.title}</span>
              <button className="btn" onClick={() => window.lmzh.copy(code).then(() => { setCopied(x.id); setTimeout(() => setCopied(''), 1400); })}>
                {copied === x.id ? 'Copied' : 'Copy'}
              </button>
            </div>
            {x.note && <div className="row-sub">{x.note}</div>}
            <pre className="example-code mono">{code}</pre>
          </div>
        );
      })}
    </div>
  );
}

export function ServerScreen({ engine }: { engine: EngineState }) {
  const { st, log, setSt } = useServer();
  const [loaded, setLoaded] = useLoaded(engine, st);
  const [port, setPort] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (st && !port) setPort(String(st.port)); }, [st, port]);
  if (!st) return <div className="page"><h2>Local server</h2></div>;

  const base = `http://127.0.0.1:${st.running && st.activePort ? st.activePort : st.port}/v1`;
  const configure = async (p: ServerConfigPatch) => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try { setSt(await window.lmzh.server.configure(p)); } catch (e) {
      setErr(String((e as Error).message).replace(/^.*Error: /, ''));
      setPort(String(st.port)); // the port it really uses
    } finally { setBusy(false); }
  };
  const startStop = async () => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try { setSt(await (st.running ? window.lmzh.server.stop() : window.lmzh.server.start())); } catch (e) {
      setErr(String((e as Error).message).replace(/^.*Error: /, ''));
    } finally { setBusy(false); }
  };
  const unload = async (file: string) => {
    setErr('');
    try { setLoaded(await window.lmzh.server.unload(file)); } catch (e) { setErr(String((e as Error).message).replace(/^.*Error: /, '')); }
  };
  const changed = [!st.loadOnRequest, st.requestIdleMin !== 30, st.allowDownloads, !st.separateThinking, st.memory, st.keepRunning].filter(Boolean).length;

  return (
    <div className="page wide">
      <div className="page-head">
        <h2>Local server</h2>
        <button className={`btn ${st.running ? '' : 'primary'}`} disabled={busy} onClick={startStop}>
          {st.running ? 'Stop server' : 'Start server'}
        </button>
      </div>
      <p className="row-sub intro">
        Lets other programs on this PC use your loaded model, the same way they would use an online
        AI service. It listens on this PC only: nothing on your network or the internet can reach it,
        and web pages in your browser are refused.
      </p>

      <section className="card">
        <div className="row">
          <div>
            <div className="row-title"><span className={`dot ${st.running ? 'ready' : ''}`} /> {st.running ? 'Running' : 'Stopped'}</div>
            <div className="row-sub">
              {engine.status === 'ready' ? `Serving ${engine.model}`
                : engine.idleUnloaded ? `${engine.idleUnloaded.name} was unloaded after being idle: the next request loads it again.`
                  : st.loadOnRequest ? 'No model loaded: a request that names one of your models loads it.'
                    : 'No model loaded: requests will be told to load one first.'}
            </div>
          </div>
          <label className="port">
            Port
            <input value={port} inputMode="numeric" lang="en" dir="ltr" onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
              onBlur={() => Number(port) !== st.port && configure({ port: Number(port) })}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
          </label>
        </div>
        {st.running && st.notice && <div className="note pad-row">{st.notice}</div>}
        {(st.error || err) && <div className="note error pad-row">{err || st.error}</div>}
        <CopyField label="Address" value={base} />
        <div className="row">
          <div>
            <div className="row-title">Require the key</div>
            <div className="row-sub">Programs must send this key. Recommended.</div>
          </div>
          <Toggle on={st.requireKey} label="Require the API key" onChange={(v) => configure({ requireKey: v })} />
        </div>
        {st.requireKey && (
          <>
            <CopyField label="Key" value={st.key} secret />
            <div className="row"><div className="row-sub">Make a new key if you shared this one by mistake. Programs using the old key will stop working.</div>
              <button className="btn" disabled={busy} onClick={() => configure({ newKey: true })}>New key</button></div>
          </>
        )}
        <div className="row">
          <div>
            <div className="row-title">Start with LMZH</div>
            <div className="row-sub">Turn the server on whenever LMZH opens.</div>
          </div>
          <Toggle on={st.autoStart} label="Start with LMZH" onChange={(v) => configure({ autoStart: v })} />
        </div>
      </section>

      <h3 className="sub-head">Loaded models</h3>
      <section className="card loaded-card">
        {loaded.length === 0 && <p className="row-sub">No model is loaded.</p>}
        {loaded.map((m) => (
          <div className="row" key={m.file}>
            <div>
              <div className="row-title">{m.name}</div>
              <div className="row-sub">
                {m.where === 'main' ? 'The main model (chats use it)' : 'Loaded alongside the main model'}
                {m.embedding ? ' · embeddings' : ''}{m.byRequest ? ` · loaded for a program, unloads after ${IDLE_OPTIONS.find((o) => o.value === st.requestIdleMin)?.label || `${st.requestIdleMin} minutes`} unused` : ''}
              </div>
            </div>
            <button className="btn" onClick={() => unload(m.file)}>Unload</button>
          </div>
        ))}
      </section>

      <div className="server-folds">
        <Fold id="server-options" title="More options" sub={changed ? `Loading on request, downloads, thinking, conversations, closing the window · ${changed} changed` : 'Loading on request, downloads, thinking, conversations, closing the window.'}>
          <Row title="Load on request" sub="A request that names one of your models (by its name or file name) loads it. Only models in your model folders, one at a time, and only for programs that send the key.">
            <Toggle on={st.loadOnRequest} label="Load on request" onChange={(v) => configure({ loadOnRequest: v })} />
          </Row>
          <Row title="Unload a model loaded on request after" sub="When no program has used it for this long. Models you load yourself are never unloaded by this.">
            <Select label="Unload a model loaded on request after" value={st.requestIdleMin} disabled={!st.loadOnRequest}
              options={IDLE_OPTIONS} onChange={(v) => configure({ requestIdleMin: v })} />
          </Row>
          <Row title="Let programs download models" sub="Programs with the key may download models from Hugging Face into your model folders, while Internet access is on. They show in Discover's downloads.">
            <Toggle on={st.allowDownloads} label="Let programs download models" onChange={(v) => configure({ allowDownloads: v })} />
          </Row>
          <Row title="Send thinking separately" sub={st.separateThinking ? 'A thinking model\'s thinking comes in its own "reasoning_content" field, apart from the answer.' : 'Thinking stays inside the answer\'s text, between <think> tags.'}>
            <Toggle on={st.separateThinking} label="Send thinking separately" onChange={(v) => configure({ separateThinking: v })} />
          </Row>
          <Row title="Remember conversations" sub={st.memory
            ? `Programs can send a "conversation" id and only their new message; LMZH adds the earlier ones. Kept in memory only, never saved, forgotten when the server stops. Only for programs that send the key; any of them can continue a conversation whose id it knows. ${st.remembered ? `${st.remembered} remembered now.` : 'None remembered now.'}`
            : 'Off: programs send the whole conversation each time, as usual.'}>
            {st.memory && st.remembered > 0 && <ConfirmButton label="Forget all" ask="Forget them?" onConfirm={async () => setSt(await window.lmzh.server.forget())} />}
            <Toggle on={st.memory} label="Remember conversations" onChange={(v) => configure({ memory: v })} />
          </Row>
          <Row title="Keep the server running when the window is closed" sub="LMZH stays in the tray while the server runs, so programs can keep using it. Open or quit it from the tray icon.">
            <Toggle on={st.keepRunning} label="Keep the server running when the window is closed" onChange={(v) => configure({ keepRunning: v })} />
          </Row>
        </Fold>
        <Fold id="server-howto" title="How to use" sub="What each address does, with examples to copy (curl, Python, JavaScript).">
          <HowTo base={base} model={loaded[0]?.name || ''} needKey={st.requireKey} />
        </Fold>
        <Fold id="server-engine-log" title="Engine log" sub="The engine's own messages, for finding out why something failed.">
          <EngineLog />
        </Fold>
      </div>

      <h3 className="sub-head">Requests</h3>
      <section className="card log-card">
        {log.length === 0 && <p className="row-sub">No requests yet.</p>}
        {[...log].reverse().slice(0, 50).map((l, i) => (
          <div className="log-row" key={`${l.time}-${i}`}>
            <span className="faint">{new Date(l.time).toLocaleTimeString('en-GB')}</span>
            <span className="mono">{l.method} {l.path}</span>
            <span className={`status s${String(l.status)[0]}`}>{l.status}</span>
            <span className="faint">{l.ms} ms</span>
          </div>
        ))}
      </section>
    </div>
  );
}
