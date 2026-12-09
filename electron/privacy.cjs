// Privacy proof: what LMZH's window asked the network for this session, and a check of every
// open connection of LMZH's own processes (the app, its window, the engines) as Windows lists
// them. It only watches and reads; what is allowed stays decided by netguard.cjs alone.
const { execFile } = require('node:child_process');

const started = Date.now();
const counts = { local: 0, outside: 0, blocked: 0, app: 0 };
const recent = []; // the last web requests: { time, kind, target }
const MAX_RECENT = 60;
const THIS_PC = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** Records one request the window made: `allowed` is the guard's answer for it. */
function record(url, allowed) {
  let u;
  try { u = new URL(url); } catch { counts.blocked += allowed ? 0 : 1; return; }
  if (!/^(https?|wss?):$/.test(u.protocol)) { if (allowed) counts.app++; else counts.blocked++; return; }
  const local = THIS_PC.has(u.hostname.toLowerCase());
  const kind = !allowed ? 'blocked' : local ? 'local' : 'outside';
  counts[kind]++;
  // Host and path only: never the query, which can hold keys.
  recent.push({ time: Date.now(), kind, target: `${u.host}${u.pathname}`.slice(0, 120) });
  if (recent.length > MAX_RECENT) recent.shift();
}

const run = (cmd, args, ms) => new Promise((resolve) => {
  execFile(cmd, args, { windowsHide: true, timeout: ms, maxBuffer: 8 * 1024 * 1024 }, (err, out) => resolve(err ? '' : String(out)));
});

/** The system's process list: [{ pid, parent, name, born }] (born: a start time, larger is later). */
async function processRows() {
  if (process.platform !== 'win32') {
    // ps: seconds since each process started, so "born" is now minus that.
    const out = await run('ps', ['-eo', 'pid=,ppid=,etimes=,comm='], 15000);
    const now = Math.floor(Date.now() / 1000);
    return out.split(/\r?\n/).map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
      .map(([, pid, parent, age, name]) => ({ pid: Number(pid), parent: Number(parent), name, born: now - Number(age) }));
  }
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)|$(if ($_.CreationDate) { $_.CreationDate.Ticks } else { 0 })" }'], 15000);
  return out.split(/\r?\n/).map((l) => l.trim().split('|')).filter((r) => r.length === 4)
    .map(([pid, parent, name, born]) => ({ pid: Number(pid), parent: Number(parent), name, born: Number(born) || 0 }));
}

/** Every process LMZH started (its window, helpers, engines), from the system's process list. */
async function processTree(rootPid = process.pid) {
  const rows = await processRows();
  const bornOf = new Map(rows.map((r) => [r.pid, r.born]));
  const mine = new Map([[rootPid, rows.find((r) => r.pid === rootPid)?.name || 'LMZH']]);
  for (let grew = true; grew;) {
    grew = false;
    // A child must have started after its parent: Windows keeps a long-gone parent's number in
    // its children, and a new LMZH process can get that number again.
    for (const r of rows) {
      if (mine.has(r.pid) || !mine.has(r.parent) || r.pid === r.parent) continue;
      if (r.born && bornOf.get(r.parent) && r.born < bornOf.get(r.parent)) continue;
      mine.set(r.pid, r.name); grew = true;
    }
  }
  return mine; // pid -> name
}

const isLoopback = (addr) => /^(127\.|\[::1\]|::1|\[::ffff:127\.|::ffff:127\.)/i.test(addr);
const isAny = (addr) => /^(0\.0\.0\.0|\[::\]|\*)/.test(addr);
const hostOf = (endpoint) => endpoint.replace(/:\d+$/, '').replace(/:\*$/, '');

/**
 * Parses `netstat -ano` into connections: { proto, local, remote, state, pid, where }, where is
 * 'this-pc' (both ends on this PC), 'outside' (the other end is another computer) or 'open'
 * (waiting for connections from other computers).
 */
function parseNetstat(text) {
  const list = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'TCP' && p.length >= 5) {
      const [proto, local, remote, state, pid] = p;
      let where = 'this-pc';
      // Waiting for connections: told by the other end (0.0.0.0:0), since Windows translates
      // the word LISTENING in other languages.
      if (state === 'LISTENING' || /^(0\.0\.0\.0|\[::\]):0$/.test(remote)) where = isLoopback(hostOf(local)) ? 'this-pc' : 'open';
      else if (!isLoopback(hostOf(remote)) && !isAny(hostOf(remote))) where = 'outside';
      list.push({ proto, local, remote, state, pid: Number(pid), where });
    } else if (p[0] === 'UDP' && p.length >= 4) {
      const [proto, local, remote, pid] = p;
      // A UDP socket bound to this PC's loopback address can only talk to this PC.
      const where = isLoopback(hostOf(local)) ? 'this-pc' : 'open';
      list.push({ proto, local, remote, state: '', pid: Number(pid), where });
    }
  }
  return list;
}

/**
 * Parses Linux's `ss -tunapH` into the same connections as parseNetstat, e.g.
 * "tcp ESTAB 0 0 127.0.0.1:41234 127.0.0.1:8080 users:(("llama-server",pid=123,fd=4))".
 */
function parseSs(text) {
  const list = [];
  for (const line of text.split(/\r?\n/)) {
    const p = line.trim().split(/\s+/);
    if (p.length < 6 || !/^(tcp|udp)$/i.test(p[0])) continue;
    const [proto, state, , , local, remote] = p;
    const pid = Number((line.match(/pid=(\d+)/) || [])[1]) || 0;
    const listening = /^(LISTEN|UNCONN)$/i.test(state);
    let where = 'this-pc';
    if (listening) where = isLoopback(hostOf(local)) ? 'this-pc' : 'open';
    else if (!isLoopback(hostOf(remote)) && !isAny(hostOf(remote))) where = 'outside';
    list.push({ proto: proto.toUpperCase(), local, remote, state: listening ? 'LISTENING' : state, pid, where });
  }
  return list;
}

let treeCache = { at: 0, tree: null };

/** LMZH's own open connections now. `fresh` reads the process list again (else at most every 10 s). */
async function connections(fresh = false) {
  if (fresh || !treeCache.tree || Date.now() - treeCache.at > 10000) treeCache = { at: Date.now(), tree: await processTree() };
  const tree = treeCache.tree;
  const all = process.platform === 'win32' ? parseNetstat(await run('netstat.exe', ['-ano'], 10000)) : parseSs(await run('ss', ['-tunapH'], 10000));
  const mine = all.filter((c) => tree.has(c.pid)).map((c) => ({ ...c, process: tree.get(c.pid) }));
  return { processes: [...tree.entries()].map(([pid, name]) => ({ pid, name })), connections: mine };
}

/** The live panel: this session's requests and the connections now. */
async function live(internetOn) {
  const now = await connections();
  return {
    since: started, internetOn, counts: { ...counts }, recent: recent.slice(-20).reverse(),
    connections: now.connections.length,
    outsideNow: now.connections.filter((c) => c.where !== 'this-pc').length,
  };
}

/** The one-click check: reads everything fresh and gives a verdict with the details behind it. */
async function check(internetOn) {
  const now = await connections(true);
  const outsideNow = now.connections.filter((c) => c.where !== 'this-pc');
  const sealed = counts.outside === 0 && outsideNow.length === 0;
  return {
    time: Date.now(), since: started, internetOn, sealed, counts: { ...counts },
    processes: now.processes, connections: now.connections, outsideNow,
  };
}

module.exports = { record, live, check, parseNetstat, parseSs, processTree };
