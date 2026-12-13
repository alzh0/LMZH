// The raw engine log (llama-server's own words): on the Local server page inside a fold, and in a
// window of its own (Pop out). Read every second and a half while it is shown; Clear only empties this
// view (the log file is the engine's own); the level filter hides the lines below it.
import { useEffect, useRef, useState } from 'react';
import type { EngineLogFile } from '../lmzh';
import { Select } from '../components/Select';
import { showLine, type LogLevel } from './apiDocs';

const KEEP = 400_000; // characters kept in the view

const LEVELS: { id: LogLevel; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'info', label: 'Info' }, { id: 'warn', label: 'Warnings' }, { id: 'error', label: 'Errors' },
];

export function EngineLog({ popped = false }: { popped?: boolean }) {
  const [files, setFiles] = useState<EngineLogFile[]>([]);
  const [name, setName] = useState('engine.log');
  const [text, setText] = useState('');
  const [level, setLevel] = useState<LogLevel>('all');
  const [follow, setFollow] = useState(true);
  const from = useRef(-1);
  const box = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let live = true;
    from.current = -1;
    setText('');
    const read = async () => {
      // Inside a closed fold nothing is read (the fold's content is not drawn then).
      if (!popped && box.current && box.current.offsetParent === null && from.current >= 0) return;
      try {
        const list = await window.lmzh.server.engineLogs();
        if (!live) return;
        setFiles(list);
        const r = await window.lmzh.server.engineLog(name, from.current);
        if (!live) return;
        from.current = r.size;
        if (r.reset) setText(r.text.slice(-KEEP));
        else if (r.text) setText((t) => (t + r.text).slice(-KEEP));
      } catch { /* the log is not there yet */ }
    };
    read();
    const t = setInterval(read, 1500);
    return () => { live = false; clearInterval(t); };
  }, [name]);

  useEffect(() => { if (follow && box.current) box.current.scrollTop = box.current.scrollHeight; }, [text, level, follow]);

  const lines = text.split(/\r?\n/).filter((l) => l && showLine(l, level));
  return (
    <div className={`engine-log ${popped ? 'popped' : ''}`}>
      <div className="engine-log-bar">
        {files.length > 1 && (
          <Select label="Which engine log" value={name} onChange={setName}
            options={files.map((f) => ({ value: f.name, label: f.label }))} />
        )}
        <div className="segmented" role="radiogroup" aria-label="Log level">
          {LEVELS.map((l) => (
            <button key={l.id} role="radio" aria-checked={level === l.id} className={level === l.id ? 'on' : ''} onClick={() => setLevel(l.id)}>{l.label}</button>
          ))}
        </div>
        <span className="grow" />
        <button className="btn" onClick={() => setText('')}>Clear</button>
        {!popped && <button className="btn" onClick={() => window.lmzh.server.popLog()}>Pop out</button>}
      </div>
      <pre ref={box} className="engine-log-text mono" tabIndex={0}
        onScroll={(e) => { const el = e.currentTarget; setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24); }}>
        {lines.length ? lines.join('\n') : files.length ? 'Nothing at this level yet.' : 'No engine log yet: it starts when a model loads.'}
      </pre>
    </div>
  );
}

/** The whole page of the popped-out engine log window. */
export function EngineLogWindow() {
  return (
    <div className="page wide engine-log-page">
      <h2>Engine log</h2>
      <p className="row-sub intro">The engine's own messages while it loads and runs models. Read only; Clear empties this view.</p>
      <EngineLog popped />
    </div>
  );
}
