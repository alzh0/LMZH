import { useEffect, useState } from 'react';
import type { EngineState, ServerLogEntry, ServerStatus } from '../lmzh';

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

export function ServerScreen({ engine }: { engine: EngineState }) {
  const { st, log, setSt } = useServer();
  const [port, setPort] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (st && !port) setPort(String(st.port)); }, [st, port]);
  if (!st) return <div className="page"><h2>Local server</h2></div>;

  const base = `http://127.0.0.1:${st.running && st.activePort ? st.activePort : st.port}/v1`;
  const configure = async (p: Parameters<typeof window.lmzh.server.configure>[0]) => {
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
                  : 'No model loaded: requests will be told to load one first.'}
            </div>
          </div>
          <label className="port">
            Port
            <input value={port} inputMode="numeric" onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))}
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
          <button className={`toggle ${st.requireKey ? 'on' : ''}`} role="switch" aria-checked={st.requireKey} aria-label="Require the API key"
            onClick={() => configure({ requireKey: !st.requireKey })}><span /></button>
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
          <button className={`toggle ${st.autoStart ? 'on' : ''}`} role="switch" aria-checked={st.autoStart} aria-label="Start with LMZH"
            onClick={() => configure({ autoStart: !st.autoStart })}><span /></button>
        </div>
      </section>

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
