// Settings › General › Speech to text: download whisper.cpp (the program) and the whisper "base" model,
// each on request and only with Internet access on; the model's license shows before its download.
// Once both are here, a microphone button appears in the message box and everything runs on this PC.
import { useEffect, useState } from 'react';
import type { EngineJob, SpeechStatus } from '../lmzh';
import { useInternet } from '../useInternet';
import { ConfirmButton } from './ConfirmButton';

const mb = (b: number) => `${Math.round(b / 1e6)} MB`;
const clean = (e: unknown) => String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function SpeechCard({ onPrivacy }: { onPrivacy?: () => void }) {
  const [st, setSt] = useState<SpeechStatus | null>(null);
  const [job, setJob] = useState<EngineJob | null>(null);
  const [error, setError] = useState('');
  const net = useInternet();
  useEffect(() => {
    let live = true;
    window.lmzh.speech.status().then((s) => { if (live) { setSt(s); setJob(s.job); } }).catch(() => {});
    const off = window.lmzh.engines.onProgress((j) => {
      if (!j || j.kind !== 'speech') return;
      setJob(j);
      if (j.state !== 'downloading' && j.state !== 'unpacking') window.lmzh.speech.status().then((s) => { if (live) setSt(s); });
    });
    return () => { live = false; off(); };
  }, []);
  if (!st || !st.available) return null;
  const busy = !!job && (job.state === 'downloading' || job.state === 'unpacking');
  const get = async (what: 'engine' | 'model') => { setError(''); try { setSt(await window.lmzh.speech.download(what)); } catch (e) { setError(clean(e)); } };
  return (
    <div className="card" id="setting-speech">
      <div className="row">
        <div><div className="row-title">Speech to text</div>
          <div className="row-sub">{st.ready
            ? 'Ready. Click the microphone in the message box, speak, and click again: your words are written into the box. It runs on this PC with whisper.cpp; the microphone is open only while you record.'
            : 'Speak instead of typing. It needs two downloads: the whisper.cpp program and a speech model. After that it works offline.'}</div></div>
        {(st.engine.installed || st.model.installed) && <ConfirmButton label="Remove" ask="Remove it?" onConfirm={async () => setSt(await window.lmzh.speech.remove())} />}
      </div>
      {!st.engine.installed && (
        <div className="row">
          <div><div className="row-title">1. The program: whisper.cpp</div>
            <div className="row-sub">{mb(st.engine.size)} from whisper.cpp's official GitHub release (MIT license), checked against its fixed checksum.</div></div>
          <button className="btn" id="speech-get-engine" disabled={busy || !net.on} title={!net.on ? 'Needs Internet access' : ''} onClick={() => get('engine')}>Download</button>
        </div>
      )}
      {!st.model.installed && (
        <div className="row">
          <div><div className="row-title">{st.engine.installed ? '' : '2. '}The model: {st.model.name}</div>
            <div className="row-sub">{mb(st.model.size)} from the whisper.cpp maintainers on Hugging Face. License: {st.model.licenseText}</div></div>
          <button className="btn" id="speech-get-model" disabled={busy || !net.on} title={!net.on ? 'Needs Internet access' : ''} onClick={() => get('model')}>Download</button>
        </div>
      )}
      {!net.on && !st.ready && <div className="row-sub engine-note">Downloads need Internet access, which is off. Turn it on in Settings <button className="link-btn" onClick={onPrivacy}>here</button>, or leave this for later.</div>}
      {busy && job && (
        <div className="engine-job">
          <div className="row">
            <div className="row-sub">{job.state === 'unpacking' ? 'Unpacking…' : `Downloading: ${mb(job.received)} of ${mb(job.total)}`}</div>
            {job.state === 'downloading' && <button className="btn" onClick={() => window.lmzh.engines.cancel()}>Cancel</button>}
          </div>
          <div className="meter"><div style={{ width: `${job.total ? Math.min(100, (job.received / job.total) * 100) : 0}%` }} /></div>
        </div>
      )}
      {job?.state === 'error' && <div className="row-sub engine-error">{job.error}</div>}
      {error && <div className="row-sub engine-error" role="alert">{error}</div>}
    </div>
  );
}
