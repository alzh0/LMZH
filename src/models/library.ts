// The Models page's list logic: what kind each model is, the filter, pinned models first, the name shown,
// and the footer's totals. Plain functions (tested in scripts/gaps-batch2.test.cjs).
import type { ModelEntry } from '../lmzh';

export type Kind = 'chat' | 'embeddings' | 'draft' | 'vision';
export const KIND_LABELS: Record<Kind, string> = { chat: 'Chat', embeddings: 'Embeddings', draft: 'Draft', vision: 'Sees pictures' };

/** The kinds a model is: a chat or an embedding model, and also a draft (for another model) or one that sees pictures. */
export function kindsOf(m: ModelEntry, all: ModelEntry[]): Kind[] {
  const k: Kind[] = [m.info?.embedding ? 'embeddings' : 'chat'];
  if (all.some((o) => o.file !== m.file && o.drafts?.includes(m.file))) k.push('draft');
  if (m.vision) k.push('vision');
  return k;
}

/** The main kind, for the table's Kind column. */
export const mainKind = (m: ModelEntry, all: ModelEntry[]): string => {
  const k = kindsOf(m, all);
  return [KIND_LABELS[k[0]], ...(k.includes('draft') ? ['draft'] : [])].join(', ');
};

/** The file name (without its folder), for "Show file names". */
export const fileName = (file: string) => file.split(/[\\/]/).pop() ?? file;

/** The name shown for a model: its own name, or its file name when the user chose that. */
export const shownName = (m: ModelEntry, fileNames: boolean) => (fileNames ? fileName(m.file) : m.name);

/** Who made it: the file's own "organization"/"author", else the first part of the link it came from. */
export function makerOf(m: ModelEntry): string {
  if (m.info?.maker) return m.info.maker;
  const repo = m.hf?.match(/^https:\/\/huggingface\.co\/([^/]+)\//)?.[1];
  return repo ?? '';
}

/** Models matching the filter box (name, file name, maker, quant or architecture) and the kind chosen. */
export function filterModels(list: ModelEntry[], query: string, kind: Kind | 'all'): ModelEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((m) => {
    if (kind !== 'all' && !kindsOf(m, list).includes(kind)) return false;
    const text = `${m.name} ${fileName(m.file)} ${makerOf(m)} ${m.quant} ${m.info?.arch ?? ''} ${m.info?.sizeLabel ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Pinned models first (in the order they were pinned), then the rest as they came. */
export function pinnedFirst(list: ModelEntry[], pinned: string[]): ModelEntry[] {
  const at = (m: ModelEntry) => { const i = pinned.indexOf(m.file); return i < 0 ? Infinity : i; };
  return list.map((m, i) => ({ m, i })).sort((a, b) => at(a.m) - at(b.m) || a.i - b.i).map((x) => x.m);
}

/** The footer: "5 models, 82.4 GB on disk". */
export function totals(list: ModelEntry[]): { count: number; bytes: number } {
  return { count: list.length, bytes: list.reduce((s, m) => s + (m.size || 0), 0) };
}
