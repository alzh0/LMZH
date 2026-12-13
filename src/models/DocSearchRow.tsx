// Settings › Models › Document search: Automatic (when an embedding model is in your model folders) or Off.
import { useEffect, useState } from 'react';
import type { DocSearchStatus } from '../lmzh';
import { Select } from '../components/Select';

export function DocSearchRow() {
  const [st, setSt] = useState<DocSearchStatus | null>(null);
  useEffect(() => { window.lmzh.docs.status().then(setSt).catch(() => {}); }, []);
  if (!st) return null;
  const sub = st.mode === 'off'
    ? 'Off. Long attached files are sent whole, and the chat shortens the conversation when they do not fit.'
    : st.model
      ? `Automatic. When attached text is too long for the model, LMZH finds the parts closest to your question with ${st.model} (on this PC) and sends only those; the reply says when it did.`
      : 'Automatic, but no embedding model is in your model folders, so long files are sent whole. Add one (for example nomic-embed-text from Discover) to use it.';
  return (
    <div className="row" id="setting-doc-search">
      <div><div className="row-title">Document search</div><div className="row-sub">{sub}</div></div>
      <Select label="Document search" value={st.mode} onChange={async (v) => setSt(await window.lmzh.docs.set(v as 'auto' | 'off'))}
        options={[{ value: 'auto', label: 'Automatic' }, { value: 'off', label: 'Off' }]} />
    </div>
  );
}
