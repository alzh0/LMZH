// Attachments: a long paste becomes a "Pasted text" card instead of
// filling the message box, and text files can be dropped onto the chat. They are sent to the
// model as documents before the message. Text only, 1 MB each.
import type { Attachment } from '../lmzh';

export const PASTE_CHARS = 2000;   // a paste longer than this becomes an attachment
export const PASTE_LINES = 40;     // ...or with more lines than this
export const FILE_LIMIT = 1024 * 1024;

export function isLongPaste(text: string): boolean {
  return text.length > PASTE_CHARS || text.split('\n').length > PASTE_LINES;
}

export function pastedAttachment(text: string): Attachment {
  return { name: `Pasted text, ${text.split('\n').length} lines`, text };
}

/** Reads dropped files; anything too big or not text is skipped with a reason. */
export async function readDropped(files: FileList | File[]): Promise<{ added: Attachment[]; skipped: string[] }> {
  const added: Attachment[] = [];
  const skipped: string[] = [];
  for (const f of Array.from(files)) {
    if (f.size > FILE_LIMIT) { skipped.push(`${f.name} (over 1 MB)`); continue; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const text = new TextDecoder('utf-8').decode(bytes);
    if (bytes.includes(0) || text.includes('�')) { skipped.push(`${f.name} (not a text file)`); continue; }
    added.push({ name: f.name, text });
  }
  return { added, skipped };
}

/** The documents block put before a message (and used for a project's files). */
export function documents(list: Attachment[]): string {
  return list.map((a) => `<document name="${a.name.replace(/"/g, "'")}">\n${a.text}\n</document>`).join('\n\n');
}

export function sizeLabel(text: string): string {
  const kb = new Blob([text]).size / 1024;
  return kb < 1 ? `${Math.max(1, Math.round(kb * 1024))} B` : `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
}
