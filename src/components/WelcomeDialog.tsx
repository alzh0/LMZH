// The first-start welcome: a short list of settings worth a look, each optional, all changeable
// later in Settings. Shown once; Skip and Start chatting both close it for good.
import { useEffect, useState } from 'react';
import { applyTheme, savedTheme, type ThemeChoice } from '../theme';
import type { PrefsApi } from '../prefs';
import type { ChatFont, ModelEntry, PrivacyCheck } from '../lmzh';
import { Switch } from './SettingsScreen';
import { useHelper } from '../models/HelperCard';
import { suggestPair, useAutoSwitch } from '../models/AutoSwitchCard';
import { PriceInputs, usePowerPrice } from '../models/PowerCard';
import { LogoMark } from './Icons';
import { MODEL_FILES_NOTE } from '../models/fileNote';
import { useInternet } from '../useInternet';

/** Sizes to pick from, as zoom levels (each level is 1.2 times, as Ctrl+= steps). */
const ZOOMS = [90, 100, 110, 125, 150].map((p) => ({ z: Math.log(p / 100) / Math.log(1.2), label: `${p}%` }));

const THEMES: { id: ThemeChoice; label: string }[] = [{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'Match Windows' }];
const FONTS: { id: ChatFont; label: string }[] = [{ id: 'default', label: 'Default' }, { id: 'sans', label: 'Inter' }, { id: 'dyslexic', label: 'Dyslexia-friendly' }];

function Item({ n, title, sub, isNew, children }: { n: number; title: string; sub: string; isNew?: boolean; children: React.ReactNode }) {
  return (
    <div className="welcome-item">
      <span className="welcome-n">{n}</span>
      <div className="welcome-text">
        <div className="row-title">{title}{isNew && <span className="new-chip">New</span>}</div>
        <div className="row-sub">{sub}</div>
      </div>
      <div className="welcome-control">{children}</div>
    </div>
  );
}

export function WelcomeDialog({ prefs, onClose }: { prefs: PrefsApi; onClose: () => void }) {
  const [theme, setTheme] = useState<ThemeChoice>(savedTheme());
  const [zoom, setZoomState] = useState(0);
  useEffect(() => { window.lmzh.desktop.status().then((d) => setZoomState(d.zoom)); }, []);
  const setZoom = async (z: number) => setZoomState((await window.lmzh.desktop.set({ zoom: z })).zoom);
  const [name, setName] = useState(prefs.prefs.name);
  const [models, setModels] = useState<ModelEntry[] | null>(null);
  const [check, setCheck] = useState<PrivacyCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const { helper, set: setHelper } = useHelper();
  const { auto, set: setAuto } = useAutoSwitch();
  const power = usePowerPrice();
  const net = useInternet();
  useEffect(() => { window.lmzh.listModels().then(setModels); }, []);
  useEffect(() => { applyTheme(theme); }, [theme]);

  const finish = async () => {
    if (name.trim() !== prefs.prefs.name) await prefs.set({ name: name.trim() });
    await window.lmzh.welcome.done();
    onClose();
  };
  const addFolder = async () => { await window.lmzh.addModelFolder(); setModels(await window.lmzh.listModels()); };
  const autoOn = (v: boolean) => {
    if (!v) return setAuto({ on: false });
    const pair = suggestPair(models ?? []);
    setAuto({ on: true, quick: auto.quick || pair.quick, strong: auto.strong || pair.strong });
  };
  const fits = models?.filter((m) => m.fit?.level === 'fits').length ?? 0;

  return (
    <div className="dialog-backdrop welcome-backdrop">
      <div className="welcome-modal" role="dialog" aria-modal="true" aria-label="Welcome to LM Manager LMZH">
        <header className="welcome-head">
          <LogoMark size={34} />
          <div>
            <h2>Welcome to LM Manager LMZH</h2>
            <p className="row-sub">A few settings worth a look before you start. Everything is optional and stays changeable in Settings.</p>
          </div>
        </header>
        <div className="welcome-list">
          <Item n={1} title="Internet access" sub={net.on
            ? 'On: LMZH can connect outside this PC, for example to download models. Your chats stay on this PC.'
            : 'Off: LMZH works fully offline and nothing leaves your PC. Turn it on to download models in Discover or send problem reports; you can turn it off any time.'}>
            <Switch on={net.on} label="Internet access" onChange={(v) => net.change(v)} />
          </Item>
          <Item n={2} title="Colour mode" sub="Light, dark, or the same as Windows.">
            <div className="segmented">{THEMES.map((t) => <button key={t.id} className={theme === t.id ? 'on' : ''} onClick={() => setTheme(t.id)}>{t.label}</button>)}</div>
          </Item>
          <Item n={3} title="Size" sub="How big LMZH looks. Ctrl+= and Ctrl+- change it later too.">
            <div className="segmented">{ZOOMS.map((o) => <button key={o.z} className={Math.abs(zoom - o.z) < 0.01 ? 'on' : ''} onClick={() => setZoom(o.z)}>{o.label}</button>)}</div>
          </Item>
          <Item n={4} title="Chat font" sub="Dyslexia-friendly uses wider, easier letters.">
            <div className="segmented">{FONTS.map((f) => <button key={f.id} className={prefs.prefs.chatFont === f.id ? 'on' : ''} onClick={() => prefs.set({ chatFont: f.id })}>{f.label}</button>)}</div>
          </Item>
          <Item n={5} title="What should LMZH call you?" sub="Used in the greeting and given to the model.">
            <input className="text-input" aria-label="Your name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          </Item>
          <Item n={6} title="Your models" sub={`${models === null ? 'Looking for models…'
            : models.length ? `Found ${models.length} models; ${fits} fit fully on your graphics card.` : 'No models found yet. Add the folder where you keep them.'} ${MODEL_FILES_NOTE}`}>
            <button className="btn" onClick={addFolder}>Add folder</button>
          </Item>
          <Item n={7} isNew title="Helper AI" sub={helper.installed
            ? 'A tiny AI built into LMZH. It names chats, helps the auto switch and explains app words. Runs on the processor.'
            : 'A tiny AI built into LMZH. Not installed in this copy.'}>
            <Switch on={helper.on} disabled={!helper.installed} label="Helper AI" onChange={(v) => { if (helper.installed) setHelper(v); }} />
          </Item>
          <Item n={8} isNew title="Auto model switch" sub="A quick model for simple messages, a strong one for hard questions. Picks the pair from your models.">
            <Switch on={auto.on} label="Auto model switch" onChange={autoOn} />
          </Item>
          <Item n={9} isNew title="Privacy proof" sub={check
            ? ((check.verdict ?? (check.sealed ? 'sealed' : 'warning')) === 'sealed' ? `✓ No connection left this PC: ${check.connections.length} open connections, all inside this PC.`
              : check.verdict === 'allowed' ? '✓ The internet was used only as you allowed (see Settings › Privacy).'
              : 'Something reached the internet: see Settings › Privacy.')
            : 'Check every connection LMZH has open, straight from Windows.'}>
            <button className="btn" disabled={checking} onClick={async () => { setChecking(true); try { setCheck(await window.lmzh.privacy.check()); } catch { /* shown as not checked */ } finally { setChecking(false); } }}>
              {checking ? 'Checking…' : 'Check now'}</button>
          </Item>
          <Item n={10} isNew title="Energy and cost" sub="Show each reply's energy and each chat's electricity cost (graphics card only). The Models page always shows the card's temperature and power.">
            <div className="welcome-price">{power.price.show && <PriceInputs />}
              <Switch on={power.price.show} label="Energy and cost" onChange={(v) => power.setPrice({ show: v })} /></div>
          </Item>
        </div>
        <footer className="welcome-foot">
          <button className="btn" onClick={async () => { await window.lmzh.welcome.done().catch(() => {}); onClose(); }}>Skip</button>
          <button className="btn primary" onClick={finish}>Start chatting</button>
        </footer>
      </div>
    </div>
  );
}
