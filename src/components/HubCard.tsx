// The LMZH Hub on the Skills page: shared presets and skills to browse and add. Shown only when the
// Hub is available; off by default; works only while Internet access is on. Every skill goes through
// the NVIDIA skill scanner before it is added.
import { useEffect, useState, type ReactElement } from 'react';
import type { HubItem } from '../lmzh';

type St = { available: boolean; on: boolean; internet: boolean };

export function HubCard({ Switch, onPrivacy }: { Switch: (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactElement; onPrivacy?: () => void }) {
  const [st, setSt] = useState<St | null>(null);
  const [items, setItems] = useState<HubItem[] | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { window.lmzh.hub.status().then(setSt); }, []);
  if (!st?.available) return null;
  const clean = (e: unknown) => String((e as Error).message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const browse = async () => { setMsg(''); setItems(null); try { setItems(await window.lmzh.hub.browse()); } catch (e) { setMsg(clean(e)); } };
  const add = async (i: HubItem) => {
    setBusy(i.id); setMsg('');
    try {
      const r = await window.lmzh.hub.install(i.id);
      setMsg(r.added ? `Added ${r.kind === 'skill' ? 'the skill' : 'the preset'} "${r.added}".${r.kind === 'skill' ? ' Turn it on in Skills above.' : ' Pick it from Presets in a chat.'}` : 'Not added.');
    } catch (e) { setMsg(clean(e)); }
    setBusy('');
  };
  return (
    <section className="card hub-card" id="hub-card">
      <div className="row">
        <div>
          <div className="row-title">LMZH Hub</div>
          <div className="row-sub">Presets and skills other LMZH users share. Off by default. Every skill is checked by the NVIDIA skill scanner before it is added, and nothing you have is ever sent.</div>
        </div>
        <Switch on={st.on} label="LMZH Hub" onChange={async (v) => setSt(await window.lmzh.hub.set(v))} />
      </div>
      {st.on && !st.internet && <div className="row-sub hub-offline">It needs Internet access. Turn it on in Settings <button className="link-btn" onClick={onPrivacy}>here</button>.</div>}
      {st.on && st.internet && (
        <>
          <div className="row"><div className="row-sub">{items ? `${items.length} shared item${items.length === 1 ? '' : 's'}` : 'See what is shared.'}</div><button className="btn" onClick={browse}>{items ? 'Look again' : 'Browse'}</button></div>
          {items?.map((i) => (
            <div className="row hub-item" key={i.id}>
              <div>
                <div className="row-title">{i.name} <span className="chip">{i.kind === 'skill' ? 'Skill' : 'Preset'}</span></div>
                <div className="row-sub">{i.description}{i.author ? ` · by ${i.author}` : ''}</div>
              </div>
              <button className="btn" disabled={!!busy} onClick={() => add(i)}>{busy === i.id ? 'Adding…' : 'Add'}</button>
            </div>
          ))}
        </>
      )}
      {msg && <div className="row-sub hub-msg" role="status">{msg}</div>}
    </section>
  );
}
