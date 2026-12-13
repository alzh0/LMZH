// Privacy proof: a live view of every network request LMZH's window made this session, and a
// one-click check of every open connection of LMZH's own processes, as Windows lists them.
import { useEffect, useState, type ReactNode } from 'react';
import type { FirewallStatus, PrivacyCheck, PrivacyCounts, PrivacyLive, PrivacyVerdict } from '../lmzh';

const time = (t: number) => new Date(t).toLocaleTimeString('en-GB');
const KIND: Record<string, string> = { local: 'This PC', outside: 'Internet', blocked: 'Blocked' };

/** The internet use in one line: where to, what for, and since when it stopped. */
function onlineLine(r: { counts: PrivacyCounts; internetOn: boolean; offAt?: number; sites?: PrivacyCheck['sites'] }): string {
  const what = r.sites?.length ? ` (${r.sites.map((s) => `${s.host}${s.purpose ? `: ${s.purpose}` : ''}`).join(', ')})` : '';
  const off = !r.internetOn ? (r.offAt ? `; none since Internet access was turned off at ${time(r.offAt)}` : '; Internet access is off now') : '';
  return `${r.counts.outside} request${r.counts.outside === 1 ? '' : 's'} while Internet access was on${what}${off}.`;
}

const HEAD: Record<PrivacyVerdict, string> = {
  sealed: 'No connection has left this PC',
  allowed: 'Used the internet only as you allowed',
  warning: 'Check this: an unexpected connection',
};

function report(r: PrivacyCheck): string {
  const v = r.verdict ?? (r.sealed ? 'sealed' : 'warning');
  const own = r.processes.filter((p) => !p.helper);
  const helpers = r.processes.filter((p) => p.helper);
  const lines = [
    `LMZH privacy check, ${new Date(r.time).toLocaleString('en-GB')}`,
    `Result: ${v === 'sealed' ? 'no connection left this PC.' : v === 'allowed' ? 'LMZH used the internet only while Internet access was on, for what it is for.' : 'something needs a look (see below).'}`,
    `Internet access setting: ${r.internetOn ? 'on' : 'off'}`,
    `Since LMZH started (${new Date(r.since).toLocaleString('en-GB')}): ${r.counts.local} requests to this PC, ${r.counts.blocked} blocked before leaving.`,
    ...(r.counts.outside ? [`Internet: ${onlineLine(r)}`] : []),
    `LMZH's processes (${own.length}): ${own.map((p) => `${p.name} (${p.pid})`).join(', ')}`,
    ...(helpers.length ? [`The check's own helpers, started just now to read the lists (${helpers.length}): ${helpers.map((p) => `${p.name} (${p.pid})`).join(', ')}`] : []),
    `Open connections (${r.connections.length}), from Windows' own list:`,
    ...r.connections.map((c) => `  ${c.proto} ${c.local} -> ${c.remote} ${c.state} [${c.process}] ${c.where === 'this-pc' ? 'this PC' : c.where}${c.site ? `: ${c.site}` : ''}`),
    ...(r.sites?.length ? ['Internet sites asked for since LMZH started:', ...r.sites.map((s) => `  ${s.host}${s.purpose ? ` (${s.purpose})` : ''}: ${s.requests} request${s.requests === 1 ? '' : 's'}`)] : []),
  ];
  return lines.join('\n');
}

/** `afterFirewall`: the Internet access switch, which always sits right under the firewall line, at the top of Privacy. */
export function PrivacyCard({ afterFirewall }: { afterFirewall?: ReactNode } = {}) {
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
    try { setResult(await window.lmzh.privacy.check()); } catch { /* shown as not checked */ } finally { setChecking(false); }
  };
  const liveVerdict: PrivacyVerdict = live?.verdict ?? (live && (live.counts.outside > 0 || live.outsideNow > 0) ? 'warning' : 'sealed');

  return (
    <div className="card privacy-card">
      <FirewallRow />
      {afterFirewall}
      <div className="row">
        <div>
          <div className="row-title">Privacy proof</div>
          <div className="row-sub">Every request LMZH's window made since it started, live. The check reads every open TCP connection
            of LMZH's own processes from Windows itself, so it shows what really happened, not just what LMZH says (UDP, a small part
            of internet traffic, cannot be read this way).</div>
        </div>
        <button className="btn primary" onClick={check} disabled={checking}>{checking ? 'Checking…' : 'Check now'}</button>
      </div>
      {live && (
        <div className={`privacy-status ${liveVerdict === 'warning' ? 'warn' : liveVerdict === 'allowed' ? 'allowed' : 'ok'}`} role="status">
          <span className="privacy-dot" />
          <span className="privacy-head">{HEAD[liveVerdict]}</span>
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
        <div className={`privacy-result ${(result.verdict ?? 'warning') === 'warning' ? 'warn' : result.verdict === 'allowed' ? 'allowed' : 'ok'}`}>
          <div className="privacy-result-head">{result.verdict === 'sealed' ? '✓ Checked: no connection left this PC' : result.verdict === 'allowed' ? '✓ Checked: internet used only as you allowed' : 'Checked: something needs a look'}</div>
          <div className="row-sub">
            {time(result.time)}: {result.processes.filter((p) => !p.helper).length} LMZH processes checked
            ({[...new Set(result.processes.filter((p) => !p.helper).map((p) => p.name))].join(', ')}). {result.connections.length} open connections,{' '}
            {result.outsideNow.length === 0 ? 'every one inside this PC.' : `${result.outsideNow.length} reaching outside this PC${result.outsideNow.every((c) => c.site) ? ` (${[...new Set(result.outsideNow.map((c) => c.site))].join(', ')})` : ''}.`}{' '}
            {result.counts.outside === 0 ? 'No request went to the internet since LMZH started.' : onlineLine(result)}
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

/**
 * "Offline, enforced by Windows": whether Windows Firewall's block rules are on for LMZH and every
 * program it runs (read from Windows), with a button that sets them up (Windows asks first).
 */
function FirewallRow() {
  const [st, setSt] = useState<FirewallStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [internet, setInternet] = useState(false);
  const [ownTools, setOwnTools] = useState(0);
  const read = () => Promise.all([window.lmzh.firewall.status(), window.lmzh.internet.status(), window.lmzh.mcp.status()])
    .then(([f, i, m]) => {
      setSt(f); setInternet(i);
      setOwnTools(m.on ? m.servers.filter((x) => x.enabled && x.allowOffline).length : 0);
    })
    .catch(() => setSt({ available: false, enforced: false, reason: 'Windows Firewall could not be read.' }));
  useEffect(() => {
    read();
    const offNet = window.lmzh.internet.onChange(() => { setTimeout(read, 500); });
    const offTools = window.lmzh.mcp.onChange(() => { read(); });
    return () => { offNet(); offTools(); };
  }, []);
  const title = <div className="row-title">Offline, enforced by Windows</div>;
  if (!st || !st.available) {
    return (
      <div className="row">
        <div>
          {title}
          <div className="row-sub">
            {!st ? 'Checking…' : internet ? 'Internet access is on.' : `${st.reason || ''} LMZH's own lock still keeps it offline.`}
          </div>
        </div>
      </div>
    );
  }
  const enforce = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await window.lmzh.firewall.enforce();
      setSt(r);
      setMsg(r.declined ? 'Windows was not allowed to change the rules.' : r.error || '');
    } catch (e) { setMsg(String((e as Error).message || e)); } finally { setBusy(false); }
  };
  const on = st.enforced && !internet;
  // Rules left on while Internet access is on (for example after a declined prompt) still block LMZH.
  const stuck = internet && (st.rules ?? 0) > 0;
  const warn = internet ? stuck : !on;
  return (
    <div className="row">
      <div>
        {title}
        <div className={`row-sub ${warn ? 'error-text' : ''}`}>
          {stuck ? "Internet access is on, but Windows' block rules are still there, so LMZH cannot reach the internet."
            : internet ? 'Internet access is on, so Windows does not block LMZH now.'
              : on ? `\u2713 Windows Firewall blocks LMZH's ${st.programs} programs (the app, its engines, and its own Node.js, Python and uv) from the internet. Connections inside this PC still work.`
                : `Not enforced by Windows: ${st.reason} LMZH's own lock still keeps it offline.`}
          {st.note ? ` ${st.note}` : ''}{msg ? ` ${msg}` : ''}
        </div>
        {!internet && (
          <div className="row-sub">
            Windows' rules are per program: another program that a tool starts from Windows itself (such as curl or PowerShell) is not
            covered, and Windows may still look up web addresses.
            {' '}Tool servers don't run while offline{ownTools > 0
              ? `, except ${ownTools === 1 ? 'one' : ownTools} you chose to run while offline: ${ownTools === 1 ? 'it' : 'they'} could still reach the internet in some way.`
              : '.'}
          </div>
        )}
      </div>
      {(stuck || (!internet && st.fixable)) && <button className="btn" disabled={busy} onClick={enforce}>{busy ? 'Waiting for Windows\u2026' : stuck ? 'Lift the block (Windows asks)' : 'Set up (Windows asks)'}</button>}
    </div>
  );
}
