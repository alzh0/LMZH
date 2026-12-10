// Report a problem: the user writes what happened, sees the whole report (and the picture) before
// anything happens, and picks one of two clearly separate ways: copy or save it (offline), or send it
// as a GitHub issue in their own browser (needs Internet access). Chats and file names go in only
// when ticked.
import { useEffect, useRef, useState } from 'react';
import { useInternet } from '../useInternet';

type Props = { chatId: string | null; onClose: () => void; onPrivacy: () => void };

export function ReportDialog({ chatId, onClose, onPrivacy }: Props) {
  const [shot, setShot] = useState('');
  const [what, setWhat] = useState('');
  const [expected, setExpected] = useState('');
  const [withShot, setWithShot] = useState(false);
  const [withChat, setWithChat] = useState(false);
  const [withNames, setWithNames] = useState(false);
  const [text, setText] = useState('');
  const [done, setDone] = useState('');
  const net = useInternet();
  const box = useRef<HTMLTextAreaElement>(null);

  // The picture is taken as the form opens, so it shows LMZH as it was, not this form.
  useEffect(() => { window.lmzh.report.snapshot().then(setShot).catch(() => setShot('')); box.current?.focus(); }, []);
  // The preview follows every change: what you see is exactly what is copied, saved or sent.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      window.lmzh.report.compose({ what, expected, chatId, withChat, withNames }).then((r) => { if (live) setText(r); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [what, expected, chatId, withChat, withNames]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  // A report needs a few real words about what happened: "..." or "x" tells nobody anything.
  const letters = (what.match(/[\p{L}\p{N}]/gu) || []).length;
  const words = what.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const described = letters >= 10 && words >= 3;
  const ready = described && text.length > 0;
  const title = what.trim().split('\n')[0].slice(0, 80) || 'Problem report';
  const copy = async () => { await window.lmzh.report.copy(text); setDone('Copied. Paste it wherever you like.'); };
  const save = async () => {
    const r = await window.lmzh.report.save(text, withShot && !!shot);
    if (r.ok) setDone(`Saved to ${r.file}${r.picture ? `, with the picture next to it` : ''}.`);
  };
  const github = async () => {
    const r = await window.lmzh.report.github(text, title, withShot && !!shot);
    if (r.offline) { setDone('Internet access is off, so nothing was sent.'); return; }
    if (r.ok) setDone(`Opened a new GitHub issue in your browser.${r.copied ? ' The report was long, so it is in your clipboard: paste it there.' : ''}${r.picture ? ' Drag the picture from the folder that opened into the issue.' : ''}`);
  };

  const email = async () => {
    const r = await window.lmzh.report.email(text, title, withShot && !!shot);
    if (r.ok) setDone(`Opened a new email to ${r.to} in your email app. Check it there and press Send.${r.copied ? ' The report was long, so it is in your clipboard: paste it into the email.' : ''}${r.picture ? ' Attach the picture from the folder that opened.' : ''}`);
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="report-modal" role="dialog" aria-modal="true" aria-label="Report a problem">
        <header className="report-head">
          <h2>Report a problem</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="report-body">
          <div className="report-form">
            <label className="report-field">
              <span className="row-title">What happened?</span>
              <textarea ref={box} rows={4} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="For example: the model stopped loading after I changed the context length." />
              {!described && <span className="row-sub report-need">Write a few words (at least three) about what happened, so the report can be sent.</span>}
            </label>
            <label className="report-field">
              <span className="row-title">What did you expect? <span className="faint">(optional)</span></span>
              <textarea rows={2} value={expected} onChange={(e) => setExpected(e.target.value)} />
            </label>
            <div className="report-ticks">
              <label><input type="checkbox" checked={withShot} disabled={!shot} onChange={(e) => setWithShot(e.target.checked)} /> Include a picture of the LMZH window</label>
              <label><input type="checkbox" checked={withChat} disabled={!chatId} onChange={(e) => setWithChat(e.target.checked)} /> Include this chat's messages</label>
              <label><input type="checkbox" checked={withNames} onChange={(e) => setWithNames(e.target.checked)} /> Include file names (the model file and attached files)</label>
            </div>
            <p className="row-sub">LMZH fills in the technical details on the right by itself. Your folders and user name are hidden. Nothing is sent until you choose below.</p>
            {withShot && shot && <img className="report-shot" src={shot} alt="The LMZH window as it was" />}
          </div>
          <div className="report-preview">
            <div className="row-title">The report, exactly as it will be shared</div>
            <pre>{text || 'Preparing…'}</pre>
          </div>
        </div>
        <footer className="report-foot">
          <div className="report-way">
            <div className="report-way-title">Copy or save <span className="way-tag offline">offline</span></div>
            <div className="report-way-sub">Nothing leaves your PC. Send it however you like.</div>
            <div className="report-way-btns">
              <button className="btn" disabled={!ready} onClick={copy}>Copy</button>
              <button className="btn" disabled={!ready} onClick={save}>Save as a file…</button>
            </div>
          </div>
          <div className="report-way">
            <div className="report-way-title">Send on GitHub <span className="way-tag online">needs Internet</span></div>
            {net.on
              ? <div className="report-way-sub">Opens a new issue in your web browser with this report in it. You check it there and press Submit.</div>
              : <div className="report-way-sub">Internet access is off. Turn it on in Settings <button className="link-btn" onClick={() => { onClose(); onPrivacy(); }}>here</button>, or use Copy or save.</div>}
            <div className="report-way-btns">
              <button className="btn primary" disabled={!ready || !net.on} onClick={github}>Send on GitHub</button>
            </div>
          </div>
          <div className="report-way">
            <div className="report-way-title">Send by email <span className="way-tag offline">no account needed</span></div>
            <div className="report-way-sub">Opens your own email app with this report to LMZH. You check it there and press Send. Your email address is used only to answer you (see the Privacy Policy).</div>
            <div className="report-way-btns">
              <button className="btn" disabled={!ready} onClick={email}>Send by email</button>
            </div>
          </div>
        </footer>
        {done && <div className="report-done" role="status">{done}</div>}
      </div>
    </div>
  );
}
