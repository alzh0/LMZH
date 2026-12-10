// The offline lock for the main process's own Node.js connections. Electron's `net` and the window go
// through the session's request guard (netguard.cjs, installed in main.cjs); Node's own sockets, `fetch`,
// http/https and name lookups do not. This puts the same rule on them, at the one place every Node
// connection passes (net.Socket's connect, which http, https, tls and fetch all use) and on name lookups:
// while Internet access is off, only this PC. Nothing in LMZH needs more today (its Node connections go
// to its own engines on 127.0.0.1), so this only stops a future mistake.
const net = require('node:net');
const dns = require('node:dns');

/** True for this PC's own addresses and names. */
function isLocalHost(host) {
  const h = String(host == null ? 'localhost' : host).trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (h === '' || h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0' || h === '::') return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/** Where a Socket.connect call goes: { path } for a local pipe, else { host }. */
function target(args) {
  let a = args[0];
  if (Array.isArray(a)) a = a[0]; // net.connect passes its arguments already normalized, as [options, callback]
  if (a && typeof a === 'object') return a.path ? { path: a.path } : { host: a.host ?? 'localhost' };
  if (typeof a === 'string' && Number.isNaN(Number(a))) return { path: a }; // connect(path)
  return { host: typeof args[1] === 'string' ? args[1] : 'localhost' }; // connect(port, host)
}

const blockedError = (host) => Object.assign(new Error(`Blocked by LMZH's offline lock: ${host} is outside this PC and Internet access is off.`),
  { code: 'ELMZHOFFLINE' });

let installed = null;

/**
 * Installs the guard once. `internetOn()` reads the user's setting at the moment of each connection;
 * `onBlocked(host)` is told about every refused one (for the privacy panel).
 */
function install(internetOn, onBlocked = () => {}) {
  if (installed) return installed;
  const allowed = (host) => isLocalHost(host) || internetOn() === true;
  const refuse = (host) => { try { onBlocked(String(host)); } catch { /* never let reporting break the guard */ } return blockedError(host); };

  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function guardedConnect(...args) {
    const t = target(args);
    if (t.path || allowed(t.host)) return connect.apply(this, args);
    const err = refuse(t.host);
    process.nextTick(() => this.destroy(err)); // reported the way a failed connection is: an 'error' event
    return this;
  };

  const lookup = dns.lookup;
  dns.lookup = function guardedLookup(host, ...rest) {
    if (allowed(host)) return lookup.call(this, host, ...rest);
    const cb = rest.find((x) => typeof x === 'function');
    const err = refuse(host);
    if (cb) process.nextTick(() => cb(err));
    return undefined;
  };
  const plookup = dns.promises.lookup;
  dns.promises.lookup = function guardedPromiseLookup(host, ...rest) {
    return allowed(host) ? plookup.call(this, host, ...rest) : Promise.reject(refuse(host));
  };
  // Asking a name server directly (dns.resolve*, reverse) always reaches outside this PC.
  const direct = ['resolve', 'resolve4', 'resolve6', 'resolveAny', 'resolveCname', 'resolveMx', 'resolveNs', 'resolveSrv', 'resolveTxt', 'resolvePtr',
    'resolveNaptr', 'resolveSoa', 'resolveCaa', 'reverse'];
  for (const name of direct) {
    if (typeof dns[name] === 'function') {
      const real = dns[name];
      dns[name] = function guardedResolve(host, ...rest) {
        if (internetOn() === true) return real.call(this, host, ...rest);
        const cb = rest.find((x) => typeof x === 'function');
        const err = refuse(host);
        if (cb) process.nextTick(() => cb(err));
        return undefined;
      };
    }
    if (typeof dns.promises[name] === 'function') {
      const real = dns.promises[name];
      dns.promises[name] = function guardedPromiseResolve(host, ...rest) {
        return internetOn() === true ? real.call(this, host, ...rest) : Promise.reject(refuse(host));
      };
    }
  }

  // UDP (dgram): sending or connecting to an address outside this PC.
  const dgram = require('node:dgram');
  const send = dgram.Socket.prototype.send;
  dgram.Socket.prototype.send = function guardedSend(...args) {
    // send(msg, [offset, length,] port, address, cb): the address is the first string after the message.
    const host = args.slice(1).find((x) => typeof x === 'string');
    if (host === undefined || allowed(host)) return send.apply(this, args);
    const cb = args.find((x) => typeof x === 'function');
    const err = refuse(host);
    if (cb) process.nextTick(() => cb(err));
    return undefined;
  };
  const dconnect = dgram.Socket.prototype.connect;
  dgram.Socket.prototype.connect = function guardedUdpConnect(port, host, ...rest) {
    if (typeof host !== 'string' || allowed(host)) return dconnect.call(this, port, host, ...rest);
    const cb = [host, ...rest].find((x) => typeof x === 'function');
    const err = refuse(host);
    if (cb) process.nextTick(() => cb(err));
    return undefined;
  };

  // fetch: refused before it starts, with a clear message (its socket would be refused anyway).
  if (typeof globalThis.fetch === 'function') {
    const realFetch = globalThis.fetch;
    globalThis.fetch = function guardedFetch(input, init) {
      let host = '';
      try { host = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url).hostname; } catch { /* let fetch report it */ }
      if (host && !allowed(host)) return Promise.reject(refuse(host));
      return realFetch.call(this, input, init);
    };
  }

  installed = { isLocalHost };
  return installed;
}

module.exports = { install, isLocalHost, target };
