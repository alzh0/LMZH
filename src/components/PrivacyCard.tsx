// Privacy proof: a live view of every network request LMZH's window made this session, and a
// one-click check of every open connection of LMZH's own processes, as Windows lists them.
import { useEffect, useState } from 'react';
import type { PrivacyCheck, PrivacyLive } from '../lmzh';

const time = (t: number) => new Date(t).toLocaleTimeString('en-GB');
const KIND: Record<string, string> = { local: 'This PC', outside: 'Internet', blocked: 'Blocked' };

function report(r: PrivacyCheck): string {
  const lines = [
    `LMZH privacy check, ${new Date(r.time).toLocaleString('en-GB')}`,
    r.sealed ? 'Result: nothing left this PC.' : 'Result: LMZH has used the internet (see below).',
    `Internet access setting: ${r.internetOn ? 'on' : 'off'}`,
    `Since LMZH started (${new Date(r.since).toLocaleString('en-GB')}): ${r.counts.local} requests to this PC, ${r.counts.outside} to the internet, ${r.counts.blocked} blocked before leaving.`,
    `Processes checked (${r.processes.length}): ${r.processes.map((p) => `${p.name} (${p.pid})`).join(', ')}`,
    `Open connections (${r.connections.length}), from Windows' own list:`,
    ...r.connections.map((c) => `  ${c.proto} ${c.local} -> ${c.remote} ${c.state} [${c.process}] ${c.where === 'this-pc' ? 'this PC' : c.where}`),
  ];
  return lines.join('\n');
}

export function PrivacyCard() {
  const [live, setLive] = useState<PrivacyLive | null>(null);
  const [result, setResult] = useState<PrivacyCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let on = true;
    const read = () => window.lmzh.privacy.live().then((l) => { if (on) setLive(l); });
    read();
    const t = setInterval(read, 3000);
    return () => { on = false; clearInterval(t); };
  }, []);
  const check = async () => {
    setChecking(true);
    setResult(await window.lmzh.privacy.check());
    setChecking(false);
  };
  const clean = live ? live.counts.outside === 0 && live.outsideNow === 0 : true;

  return (
    <div className="card privacy-card">
      <div className="row">
        <div>
          <div className="row-title">Privacy proof</div>
          <div className="row-sub">Every request LMZH made since it started, live. The check reads every open connection of LMZH's
            own processes from Windows itself, so it shows what really happened, not just what LMZH says.</div>
        </div>
        <button className="btn primary" onClick={check} disabled={checking}>{checking ? 'Checking…' : 'Check now'}</button>
      </div>
      {live && (
        <div className={`privacy-status ${clean ? 'ok' : 'warn'}`} role="status">
          <span className="privacy-dot" />
          <span className="privacy-head">{clean ? 'Nothing has left this PC' : 'LMZH has used the internet'}</span>
          <span className="privacy-counts">
            {live.counts.local} to this PC · {live.counts.outside} to the internet · {live.counts.blocked} blocked · {live.connections} open connections now
          </span>
        </div>
      )}
      {live && live.recent.length > 0 && (
        <div className="privacy-log" aria-label="Recent requests">
          {live.recent.map((r, i) => (
            <div className="privacy-row" key={`${r.time}-${i}`}>
              <span className="faint">{time(r.time)}</span>
              <span className={`privacy-kind ${r.kind}`}>{KIND[r.kind]}</span>
              <span className="mono">{r.target}</span>
            </div>
          ))}
        </div>
      )}
      {result && (
        <div className={`privacy-result ${result.sealed ? 'ok' : 'warn'}`}>
          <div className="privacy-result-head">{result.sealed ? '✓ Checked: nothing left this PC' : 'Checked: something reached the internet'}</div>
          <div className="row-sub">
            {time(result.time)}: {result.processes.length} LMZH processes checked
            ({[...new Set(result.processes.map((p) => p.name))].join(', ')}). {result.connections.length} open connections,{' '}
            {result.outsideNow.length === 0 ? 'every one inside this PC.' : `${result.outsideNow.length} reaching outside this PC.`}{' '}
            {result.counts.outside === 0 ? 'No request went to the internet since LMZH started.' : `${result.counts.outside} requests went to the internet since LMZH started.`}
            {result.counts.blocked > 0 && ` ${result.counts.blocked} were blocked before they left.`}
          </div>
          {result.outsideNow.length > 0 && (
            <div className="privacy-log">{result.outsideNow.map((c, i) => (
              <div className="privacy-row" key={i}><span className="privacy-kind outside">{c.where === 'open' ? 'Open' : 'Internet'}</span><span className="mono">{c.process}: {c.local} → {c.remote}</span></div>
            ))}</div>
          )}
          <button className="btn" onClick={() => window.lmzh.copy(report(result)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); })}>
            {copied ? 'Copied' : 'Copy report'}
          </button>
        </div>
      )}
    </div>
  );
}
