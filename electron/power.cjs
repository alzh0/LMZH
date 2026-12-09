// Power and heat: the graphics card's temperature, power draw and load from NVIDIA's own tool
// on this PC, and the energy each reply used (power x time, read every second while it writes).
// Nothing here goes online.
const { execFile } = require('node:child_process');
const { sysProgram } = require('./sysprog.cjs');
const settings = { get: () => require('./settings.cjs').get(), update: (p) => require('./settings.cjs').update(p) }; // loaded when used (tests run without Electron)

const FIELDS = 'temperature.gpu,power.draw,power.limit,utilization.gpu,fan.speed,clocks.gr';

/** One reading: { tempC, watts, limitW, load, fan, clockMHz } or null without an NVIDIA card. */
function sensors() {
  return new Promise((resolve) => {
    execFile(sysProgram('nvidia-smi'), [`--query-gpu=${FIELDS}`, '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 4000 }, (err, out) => {
        if (err) return resolve(null);
        const n = String(out).split('\n')[0].split(',').map((s) => Number(s.trim()));
        // Some cards (laptops, older ones) answer [N/A] for a reading: it is left out, not shown as NaN.
        const v = (x) => (Number.isFinite(x) ? x : null);
        resolve({ tempC: v(n[0]), watts: v(n[1]), limitW: v(n[2]), load: v(n[3]), fan: v(n[4]), clockMHz: v(n[5]) });
      });
  });
}

/** Adds the energy between two readings (trapezoid rule), in watt-hours. */
function addEnergy(meter, watts, at) {
  if (meter.lastAt && at - meter.lastAt <= 60000) meter.wh += ((meter.lastW + watts) / 2) * ((at - meter.lastAt) / 3600000);
  meter.lastW = watts; meter.lastAt = at;
  meter.peakW = Math.max(meter.peakW, watts);
}

const meters = new Map();
let nextId = 1;
let timer = null;
let sessionWh = 0;
let last = null;

async function sample() {
  const s = await sensors();
  if (!s || !Number.isFinite(s.watts)) return;
  last = { ...s, at: Date.now() };
  for (const m of meters.values()) {
    addEnergy(m, s.watts, last.at);
    if (Number.isFinite(s.tempC)) m.peakC = Math.max(m.peakC, s.tempC);
  }
}

/** Starts measuring a reply; returns its id. A meter never runs longer than a reply can (6 hours). */
function begin() {
  const id = nextId++;
  for (const [k, m] of meters) if (Date.now() - m.started > 6 * 3600000) meters.delete(k); // its end was lost (a reload)
  meters.set(id, { started: Date.now(), wh: 0, lastW: 0, lastAt: 0, peakW: 0, peakC: 0 });
  if (!timer) { sample(); timer = setInterval(sample, 1000); }
  return id;
}

/** Ends a reply's measurement: { wh, seconds, avgW, peakW, peakC }. */
async function end(id) {
  const m = meters.get(id);
  if (!m) return null;
  await sample();
  meters.delete(id);
  if (!meters.size && timer) { clearInterval(timer); timer = null; }
  const seconds = (Date.now() - m.started) / 1000;
  sessionWh += m.wh;
  return { wh: m.wh, seconds, avgW: seconds > 0 ? (m.wh * 3600) / seconds : 0, peakW: m.peakW, peakC: m.peakC };
}

/** The price of electricity per kWh, and its currency sign (the user's own; a plain default). */
function price() {
  const p = settings.get().power || {};
  return { perKwh: Number.isFinite(p.perKwh) && p.perKwh >= 0 ? p.perKwh : 0.15, currency: typeof p.currency === 'string' ? p.currency.slice(0, 4) : '$',
    show: p.show === true }; // energy and cost under replies and on chats: off by default
}

function setPrice(patch) {
  const now = price();
  const perKwh = Number(patch.perKwh);
  settings.update({ power: {
    perKwh: Number.isFinite(perKwh) && perKwh >= 0 && perKwh < 100000 ? perKwh : now.perKwh,
    currency: typeof patch.currency === 'string' ? patch.currency.trim().slice(0, 4) : now.currency,
    show: typeof patch.show === 'boolean' ? patch.show : now.show,
  } });
  return price();
}

/** The live view: a fresh reading, this session's energy, and the price. */
async function status() {
  const s = await sensors();
  return { sensors: s, sessionWh, price: price() };
}

/** The window reloaded or closed: its replies ended without telling, so their meters stop. */
function endAll() {
  meters.clear();
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { sensors, begin, end, endAll, status, price, setPrice, addEnergy };
