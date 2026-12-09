// Power and heat: the graphics card's temperature, power use and load, live, and what the
// replies cost in electricity at your own price per kWh.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { PowerPrice, PowerStatus } from '../lmzh';

const listeners = new Set<(p: PowerPrice) => void>();

/** The electricity price, shared by Settings, the Models screen and the chat. */
export function usePowerPrice() {
  const [price, setPriceState] = useState<PowerPrice>({ perKwh: 0.15, currency: '$', show: false });
  useEffect(() => {
    window.lmzh.power.status().then((s) => setPriceState(s.price));
    listeners.add(setPriceState);
    return () => { listeners.delete(setPriceState); };
  }, []);
  const setPrice = async (p: Partial<PowerPrice>) => {
    const next = await window.lmzh.power.setPrice(p);
    for (const fn of listeners) fn(next);
  };
  return { price, setPrice };
}

/** Watt-hours in short: 0.42 Wh, or 120 mWh for tiny amounts. */
export const whText = (wh: number) => (wh < 0.1 ? `${Math.max(1, Math.round(wh * 1000))} mWh` : `${wh.toFixed(2)} Wh`);

/** What `wh` costs at `price`, to two significant figures ($0.00021). */
export function costText(wh: number, price: PowerPrice): string {
  const cost = (wh / 1000) * price.perKwh;
  // Two significant figures, written out in full (never like 6.3e-7).
  const n = cost >= 1 ? cost.toFixed(2) : cost > 0 ? cost.toFixed(Math.min(12, Math.max(2, 1 - Math.floor(Math.log10(cost))))) : '0';
  return `${price.currency}${n}`;
}

function Gauge({ label, value, max, text, hot }: { label: string; value: number; max: number; text: string; hot?: boolean }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className="gauge">
      <div className="gauge-top"><span className="row-sub">{label}</span><span className="gauge-value">{text}</span></div>
      <div className={`meter ${hot ? 'hot' : ''}`}><div style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

/** The live card on the Models screen. */
export function PowerCard() {
  const [st, setSt] = useState<PowerStatus | null>(null);
  const { price } = usePowerPrice();
  useEffect(() => {
    let on = true;
    const read = () => window.lmzh.power.status().then((s) => { if (on) setSt(s); });
    read();
    const t = setInterval(read, 2000);
    return () => { on = false; clearInterval(t); };
  }, []);
  const s = st?.sensors;
  return (
    <section className="card power-card">
      <div className="row">
        <div>
          <div className="row-title">Power and heat</div>
          <div className="row-sub">{s
            ? (price.show
              ? <>Your graphics card right now. Replies this session used {whText(st!.sessionWh)} ≈ {costText(st!.sessionWh, price)} of electricity
                (at {price.currency}{price.perKwh} per kWh; change it in Settings › Models).</>
              : <>Your graphics card right now. Turn on Energy and cost in Settings › Models to see what each chat uses.</>)
            : 'Reading the graphics card… (needs an NVIDIA card)'}</div>
        </div>
      </div>
      {s && (
        <div className="gauges">
          {s.tempC !== null && <Gauge label="Temperature" value={s.tempC} max={95} text={`${Math.round(s.tempC)} °C`} hot={s.tempC >= 83} />}
          {s.watts !== null && <Gauge label="Power use" value={s.watts} max={s.limitW ?? 0}
            text={s.limitW !== null ? `${Math.round(s.watts)} W of ${Math.round(s.limitW)} W` : `${Math.round(s.watts)} W`} />}
          {s.load !== null && <Gauge label="Load" value={s.load} max={100} text={`${Math.round(s.load)}%`} />}
          {s.fan !== null && <Gauge label="Fan" value={s.fan} max={100} text={`${Math.round(s.fan)}%`} />}
        </div>
      )}
    </section>
  );
}

/** Settings › Models: the energy and cost display (off by default) and the price it uses. */
export function PowerPriceRow({ Switch }: { Switch: (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactElement }) {
  const { price, setPrice } = usePowerPrice();
  return (
    <>
      <div className="row">
        <div>
          <div className="row-title">Energy and cost</div>
          <div className="row-sub">Show the graphics card's energy under each reply and the electricity cost of each chat.</div>
        </div>
        <Switch on={price.show} label="Energy and cost" onChange={(v) => setPrice({ show: v })} />
      </div>
      {price.show && (
        <div className="row">
          <div>
            <div className="row-title">Electricity price</div>
            <div className="row-sub">Per kWh, from your power bill. Used for the cost of each chat (the graphics card's share only).</div>
          </div>
          <PriceInputs />
        </div>
      )}
    </>
  );
}

/** The currency sign and the price per kWh, saved when a field loses focus. */
export function PriceInputs() {
  const { price, setPrice } = usePowerPrice();
  const [value, setValue] = useState(String(price.perKwh));
  const [cur, setCur] = useState(price.currency);
  useEffect(() => { setValue(String(price.perKwh)); setCur(price.currency); }, [price]);
  // Closing Settings while a field is focused removes it without a blur: save what was typed then too.
  const latest = useRef({ value, cur, price, setPrice });
  latest.current = { value, cur, price, setPrice };
  useEffect(() => () => {
    const l = latest.current;
    const n = Number(l.value.replace(',', '.'));
    const patch: { currency?: string; perKwh?: number } = {};
    if (l.cur !== l.price.currency) patch.currency = l.cur;
    if (l.value.trim() && Number.isFinite(n) && n >= 0 && n !== l.price.perKwh) patch.perKwh = n;
    if (Object.keys(patch).length) l.setPrice(patch);
  }, []);
  return (
      <div className="price-inputs">
        <input className="text-input small" aria-label="Currency sign" value={cur} onChange={(e) => setCur(e.target.value)} onBlur={() => { if (cur.trim()) setPrice({ currency: cur }); else setCur(price.currency); }} />
        <input className="text-input small" inputMode="decimal" aria-label="Price per kWh" value={value} onChange={(e) => setValue(e.target.value)}
          onBlur={() => {
            // An empty or unreadable price keeps the old one (an empty field is not a price of 0).
            const n = Number(value.replace(',', '.'));
            if (!value.trim() || !Number.isFinite(n) || n < 0 || n >= 100000) setValue(String(price.perKwh));
            else setPrice({ perKwh: n });
          }} />
        <span className="faint">per kWh</span>
      </div>
  );
}
