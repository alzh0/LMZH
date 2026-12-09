// Reply versions ("< 2/3 >"): retrying a reply or editing a sent message starts a
// new version of the conversation from that message on. The message at that place keeps the
// other versions (each the whole rest of the conversation as it was) in `alts`, and
// `altIndex` says which version is showing. Older versions are never lost.
import type { Message } from './useChat';

export type Tail = Message[];

/** The rest of the conversation from `i` on, without the version list of its first message. */
function liveTail(ms: Message[], i: number): Tail {
  const [first, ...rest] = ms.slice(i);
  if (!first) return [];
  const { alts: _a, altIndex: _x, ...plain } = first;
  return [plain as Message, ...rest];
}

/** Every version at `i`, in order, the showing one in its place. */
function allVersions(ms: Message[], i: number): Tail[] {
  const m = ms[i];
  const alts = m.alts ?? [];
  const at = Math.min(m.altIndex ?? 0, alts.length);
  return [...alts.slice(0, at), liveTail(ms, i), ...alts.slice(at)];
}

export function versionCount(m: Message): number { return (m.alts?.length ?? 0) + 1; }
export function versionShown(m: Message): number { return Math.min(m.altIndex ?? 0, m.alts?.length ?? 0); }

/** Shows version `k` at `i`; the version that was showing is kept with the others. */
export function switchVersion(ms: Message[], i: number, k: number): Message[] {
  const all = allVersions(ms, i);
  if (k < 0 || k >= all.length) return ms;
  const chosen = all[k];
  const others = all.filter((_, j) => j !== k);
  return [...ms.slice(0, i), { ...chosen[0], alts: others, altIndex: k }, ...chosen.slice(1)];
}

/** Starts a new last version at `i` whose first message is `first`; the conversation ends there. */
export function startVersion(ms: Message[], i: number, first: Message): Message[] {
  const all = allVersions(ms, i);
  return [...ms.slice(0, i), { ...first, alts: all, altIndex: all.length }];
}
