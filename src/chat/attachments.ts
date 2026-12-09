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
const IMAGE = /\.(png|jpe?g|webp|gif|bmp)$/i;
const IMAGE_LIMIT = 10 * 1024 * 1024;

/** A picture file as an attachment (a data: URL), for models that can see. */
function readImage(f: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name || 'Pasted picture.png', text: '', image: String(r.result) });
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

export async function readDropped(files: FileList | File[]): Promise<{ added: Attachment[]; skipped: string[] }> {
  const added: Attachment[] = [];
  const skipped: string[] = [];
  for (const f of Array.from(files)) {
    try {
    if (IMAGE.test(f.name) || /^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) {
      if (f.size > IMAGE_LIMIT) { skipped.push(`${f.name} (pictures up to 10 MB)`); continue; }
      added.push(await readImage(f));
      continue;
    }
    if (f.size > FILE_LIMIT) { skipped.push(`${f.name} (over 1 MB)`); continue; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    const text = new TextDecoder('utf-8').decode(bytes);
    if (bytes.includes(0) || text.includes('�')) { skipped.push(`${f.name} (not a text file)`); continue; }
    added.push({ name: f.name, text });
    } catch { skipped.push(`${f.name} (cannot be read: a folder, or in use)`); }
  }
  return { added, skipped };
}

/** The documents block put before a message (and used for a project's files). */
export function documents(list: Attachment[]): string {
  return list.filter((a) => !a.image).map((a) => `<document name="${a.name.replace(/"/g, "'")}">\n${a.text.replace(/<\/document>/gi, '<\\/document>')}\n</document>`).join('\n\n');
}

/** The size of an attachment: its text, or its picture. */
export function attachmentSize(a: Attachment): string {
  if (a.image) { const kb = (a.image.length * 0.75) / 1024; return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`; }
  return sizeLabel(a.text);
}

export function sizeLabel(text: string): string {
  const kb = new Blob([text]).size / 1024;
  return kb < 1 ? `${Math.max(1, Math.round(kb * 1024))} B` : `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
}
