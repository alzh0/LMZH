// Settings › Privacy › Tools you allowed: every "Always allow" answer given in a chat, with the chat's
// name, and Take back for each (that chat then asks again). Shown only when there is at least one, so
// Settings stays calm.
import { useEffect, useState } from 'react';
import type { AllowedItem } from '../lmzh';

export function AllowedToolsCard() {
  const [items, setItems] = useState<AllowedItem[] | null>(null);
  useEffect(() => { window.lmzh.privacy.allowed().then(setItems).catch(() => setItems([])); }, []);
  if (!items) return null;
  return (
    <div className="card" id="setting-allowed-tools">
      <div className="row">
        <div><div className="row-title">Tools you allowed</div>
          <div className="row-sub">{items.length
            ? 'Each "Always allow" you gave in a chat. Take one back and that chat asks again next time.'
            : 'None. When you choose "Always allow" for reading files, a tool or running code in a chat, it shows here.'}</div></div>
        {items.length > 1 && <button className="btn" onClick={async () => setItems(await window.lmzh.privacy.revokeAll())}>Take all back</button>}
      </div>
      {items.length > 0 && (
        <ul className="allowed-list" aria-label="Tools you allowed">
          {items.map((x) => (
            <li key={`${x.kind}:${x.chatId}:${x.key}`} className="allowed-row">
              <div className="allowed-main">
                <div className="allowed-what">{x.label}</div>
                <div className="row-sub">In “{x.chatTitle}”</div>
              </div>
              <button className="btn" onClick={async () => setItems(await window.lmzh.privacy.revoke({ kind: x.kind, chatId: x.chatId, key: x.key }))}>Take back</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
