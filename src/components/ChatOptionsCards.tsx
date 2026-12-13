// The less common chat and model options, each inside a fold so Settings stays calm:
// Settings › General › Chat options, Settings › Appearance › Chat look,
// and Settings › Models › Loading and pictures.
// Every default keeps LMZH as it was before these options existed.
import { useEffect, useState, type ReactNode } from 'react';
import type { PrefsApi } from '../prefs';
import type { ChatBehave, ChatLook, ModelOpts } from '../lmzh';
import { Select } from './Select';
import { ConfirmButton } from './ConfirmButton';
import { IconChevron } from './Icons';

type SwitchType = (p: { on: boolean; label: string; onChange: (v: boolean) => void }) => ReactNode;

/** A card that folds open: a title and a short line, then its rows. Searching Settings opens it. */
export function Fold({ id, title, sub, open, children }: { id: string; title: string; sub: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="card fold settings-fold" id={id} open={open || undefined}>
      <summary>
        <div><div className="row-title">{title}</div><div className="row-sub">{sub}</div></div>
        <span className="fold-chev" aria-hidden="true"><IconChevron /></span>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

function Row({ title, sub, children }: { title: string; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="row">
      <div><div className="row-title">{title}</div><div className="row-sub">{sub}</div></div>
      {children}
    </div>
  );
}

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Settings › General › Chat options. */
export function ChatOptionsCard({ prefs, Switch, open }: { prefs: PrefsApi; Switch: SwitchType; open?: boolean }) {
  const b = prefs.prefs.behave;
  const set = (patch: Partial<ChatBehave>) => prefs.set({ behave: { ...b, ...patch } });
  const ORDER: { value: string; label: string }[] = [
    { value: 'used-desc', label: 'Last used, newest first' }, { value: 'used-asc', label: 'Last used, oldest first' },
    { value: 'created-desc', label: 'Created, newest first' }, { value: 'created-asc', label: 'Created, oldest first' },
    { value: 'name-asc', label: 'Name, A to Z' }, { value: 'name-desc', label: 'Name, Z to A' },
  ];
  return (
    <Fold id="setting-chat-options" title="Chat options" sub="How sending, editing, chat names and the chat list work." open={open}>
      <Row title="Send with" sub={b.sendKey === 'enter' ? 'Enter sends. Shift+Enter starts a new line.' : 'Shift+Enter sends. Enter starts a new line.'}>
        <Segmented label="Send with" value={b.sendKey} onChange={(v) => set({ sendKey: v })}
          options={[{ id: 'enter', label: 'Enter' }, { id: 'shift-enter', label: 'Shift+Enter' }]} />
      </Row>
      <Row title="Ctrl+R retries the last reply" sub="Asks again for a new version of the newest reply.">
        <Switch on={b.ctrlRRetry} label="Ctrl+R retries the last reply" onChange={(v) => set({ ctrlRRetry: v })} />
      </Row>
      <Row title="Double-click a message to edit it" sub="Your own messages. Edit under a message always works.">
        <Switch on={b.dblEdit} label="Double-click a message to edit it" onChange={(v) => set({ dblEdit: v })} />
      </Row>
      <Row title="Double-click a chat to rename it" sub="In the chat list. Rename in a chat's … menu always works.">
        <Switch on={b.dblRename} label="Double-click a chat to rename it" onChange={(v) => set({ dblRename: v })} />
      </Row>
      <Row title="Automatic chat names" sub={b.autoTitle === 'never' ? 'Chats keep the start of your first message as their name.'
        : b.autoTitle === 'fast' ? 'Named by the model only when it writes quickly (a name costs one more short request).'
          : 'After the first reply, the model gives the chat a short name.'}>
        <Select label="Automatic chat names" value={b.autoTitle} onChange={(v) => set({ autoTitle: v })}
          options={[{ value: 'always', label: 'Always' }, { value: 'fast', label: 'When the model is quick' }, { value: 'never', label: 'Never' }]} />
      </Row>
      <Row title="Token count in the chat list" sub="About how much each chat holds, next to its name.">
        <Switch on={b.listTokens} label="Token count in the chat list" onChange={(v) => set({ listTokens: v })} />
      </Row>
      <Row title="Chat list order" sub="Starred chats stay at the top.">
        <Select label="Chat list order" value={`${b.sort}-${b.sortDir}`} options={ORDER}
          onChange={(v) => { const [sort, sortDir] = v.split('-') as [ChatBehave['sort'], ChatBehave['sortDir']]; set({ sort, sortDir }); }} />
      </Row>
      <Row title="Chat tabs" sub="Open chats as tabs above the conversation, to switch between a few at once. Close a tab with its ×.">
        <Switch on={b.chatTabs} label="Chat tabs" onChange={(v) => set({ chatTabs: v })} />
      </Row>
      <Row title="Open the downloads list when a download starts" sub="The list behind the downloads button at the top right.">
        <Switch on={b.openDownloads} label="Open the downloads list when a download starts" onChange={(v) => set({ openDownloads: v })} />
      </Row>
      <Row title="Ask before saving a preset" sub="Shows what will be saved first, and says when a preset of the same name will be replaced.">
        <Switch on={b.askPresetSave} label="Ask before saving a preset" onChange={(v) => set({ askPresetSave: v })} />
      </Row>
      <Row title="Open the full loader instead of the quick list" sub="The model button under the message box opens the Models page, with every load setting, instead of the quick list.">
        <Switch on={b.fullLoader} label="Open the full loader instead of the quick list" onChange={(v) => set({ fullLoader: v })} />
      </Row>
    </Fold>
  );
}

/** Settings › Appearance › Chat look. */
export function ChatLookCard({ prefs, Switch, open }: { prefs: PrefsApi; Switch: SwitchType; open?: boolean }) {
  const l = prefs.prefs.look;
  const set = (patch: Partial<ChatLook>) => prefs.set({ look: { ...l, ...patch } });
  return (
    <Fold id="setting-chat-look" title="Chat look" sub="Messages, text size, thoughts and which side the sidebar is on." open={open}>
      <Row title="Your messages" sub="In a bubble on the right, or plain like the replies.">
        <Segmented label="Your messages" value={l.messageStyle} onChange={(v) => set({ messageStyle: v })}
          options={[{ id: 'bubbles', label: 'Bubbles' }, { id: 'plain', label: 'Plain' }]} />
      </Row>
      <Row title="Full-width chat" sub="The conversation uses the whole window instead of a centred column.">
        <Switch on={l.fullWidth} label="Full-width chat" onChange={(v) => set({ fullWidth: v })} />
      </Row>
      <Row title="Chat text size" sub="The conversation only; Zoom in Desktop app changes everything.">
        <Segmented label="Chat text size" value={l.textSize} onChange={(v) => set({ textSize: v })}
          options={[{ id: 'small', label: 'Small' }, { id: 'normal', label: 'Normal' }, { id: 'large', label: 'Large' }]} />
      </Row>
      <Row title="Chat text weight" sub="How bold the conversation's letters are.">
        <Segmented label="Chat text weight" value={l.textWeight} onChange={(v) => set({ textWeight: v })}
          options={[{ id: 'light', label: 'Light' }, { id: 'normal', label: 'Normal' }, { id: 'medium', label: 'Medium' }]} />
      </Row>
      <Row title="Reply info" sub="The speed and token count under replies.">
        <Segmented label="Reply info" value={l.replyInfo} onChange={(v) => set({ replyInfo: v })}
          options={[{ id: 'all', label: 'Every reply' }, { id: 'last', label: 'Last reply' }, { id: 'none', label: 'None' }]} />
      </Row>
      <Row title="Replies as plain text" sub="No headings, lists or code boxes: the text exactly as the model wrote it. One reply can also switch in its … menu.">
        <Switch on={l.plainText} label="Replies as plain text" onChange={(v) => set({ plainText: v })} />
      </Row>
      <Row title="Open thoughts by default" sub="A thinking model's thoughts start unfolded.">
        <Switch on={l.thinkingOpen} label="Open thoughts by default" onChange={(v) => set({ thinkingOpen: v })} />
      </Row>
      <Row title="Fade long thoughts" sub="Open thoughts fade at the top and follow the newest line while the model thinks.">
        <Switch on={l.thinkingFade} label="Fade long thoughts" onChange={(v) => set({ thinkingFade: v })} />
      </Row>
      <Row title="Sidebar side" sub="Where the chat list and places sit.">
        <Segmented label="Sidebar side" value={l.sidebarSide} onChange={(v) => set({ sidebarSide: v })}
          options={[{ id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }]} />
      </Row>
    </Fold>
  );
}

const PICTURES = [1024, 1536, 2048, 3072, 4096, 0];
const CONTEXTS = [4096, 8192, 16384, 32768, 65536, 131072];
const k = (n: number) => `${Math.round(n / 1024)}k`;

/** Settings › Models › Loading and pictures. */
export function ModelOptsCard({ prefs, open, Switch }: { prefs: PrefsApi; open?: boolean; Switch: SwitchType }) {
  const o = prefs.prefs.modelOpts;
  const set = (patch: Partial<ModelOpts>) => prefs.set({ modelOpts: { ...o, ...patch } });
  const [gb, setGb] = useState(String(o.safetyGB));
  useEffect(() => setGb(String(o.safetyGB)), [o.safetyGB]);
  return (
    <Fold id="setting-model-opts" title="Loading and pictures" sub="Picture size, context for new models, the memory check before a load, and model names." open={open}>
      <Row title="Picture size limit" sub={o.pictureMax ? `Pictures you send are shrunk to ${o.pictureMax} pixels on their longest side. Models see no more in a bigger one, and it costs much more context.` : 'Pictures are sent at their full size.'}>
        <Select label="Picture size limit" value={o.pictureMax} onChange={(v) => set({ pictureMax: v })}
          options={PICTURES.map((p) => ({ value: p, label: p ? `${p} px${p === 2048 ? ' (usual)' : ''}` : 'No limit' }))} />
      </Row>
      <Row title="Context for new models" sub="How much a model can keep in mind, for models you have not set yourself on the Models page. More uses more graphics memory.">
        <Select label="Context for new models" value={o.defaultContext} onChange={(v) => set({ defaultContext: v })}
          options={[{ value: 'lmzh' as const, label: 'LMZH chooses (16k)', sub: '8k for models much bigger than the card' },
            { value: 'max' as const, label: "The model's maximum" },
            ...CONTEXTS.map((c) => ({ value: c, label: k(c) }))] as { value: ModelOpts['defaultContext']; label: string; sub?: string }[]} />
      </Row>
      <Row title="Memory safety check" sub={o.safety === 'off' ? 'Off: models load even when the PC could freeze or crawl.'
        : 'Before a load, LMZH checks the model leaves enough system memory free, so Windows stays responsive. If not, it asks first.'}>
        <div className="row-actions">
          <Select label="Memory safety check" value={o.safety} onChange={(v) => set({ safety: v })}
            options={[{ value: 'off', label: 'Off' }, { value: 'relaxed', label: 'Relaxed', sub: 'Keep 0.5 GB free' },
              { value: 'balanced', label: 'Balanced (usual)', sub: 'Keep 2 GB free' }, { value: 'strict', label: 'Strict', sub: 'Keep 6 GB free' },
              { value: 'custom', label: 'Custom', sub: 'Choose how much stays free' }]} />
          {o.safety === 'custom' && (
            <label className="gb-box">
              <input className="text-input" type="text" inputMode="decimal" lang="en" dir="ltr" aria-label="GB kept free" value={gb}
                onChange={(e) => setGb(e.target.value.replace(/[^0-9.]/g, '').slice(0, 4))}
                onBlur={() => { const n = Number(gb); if (Number.isFinite(n) && n > 0) set({ safetyGB: n }); else setGb(String(o.safetyGB)); }} />
              <span className="faint">GB free</span>
            </label>
          )}
        </div>
      </Row>
      <Row title="Show file names" sub="The model's file name (for example Qwen3.5-0.8B-Q4_K_M.gguf) instead of its name, on the Models page and in the model menu.">
        <Switch on={prefs.prefs.modelLib.fileNames} label="Show file names" onChange={(v) => prefs.set({ modelLib: { ...prefs.prefs.modelLib, fileNames: v } })} />
      </Row>
      <Row title="Load anyway" sub={o.loadAnyway === 'alt' ? 'Hold Alt while you choose a model in the model menu to load it without the memory question.' : 'A model that may not fit asks you first on the Models page.'}>
        <Select label="Load anyway" value={o.loadAnyway} onChange={(v) => set({ loadAnyway: v })}
          options={[{ value: 'ask', label: 'Ask each time' }, { value: 'alt', label: 'Hold Alt to skip the question' }]} />
      </Row>
    </Fold>
  );
}

