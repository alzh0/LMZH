// Attachments: a long paste becomes a "Pasted text" card instead of
// filling the message box, and text files can be dropped onto the chat. They are sent to the
// model as documents before the message. Text only, 1 MB each.
import type { Attachment } from '../lmzh';
import { OFFICE, OFFICE_FILE_LIMIT, officeText } from './officeText';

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

/** The size a picture is shrunk to so its longest side is at most `max` (0 = no limit); null when it fits. */
export function shrinkTo(w: number, h: number, max: number): { w: number; h: number } | null {
  if (!max || (w <= max && h <= max) || w <= 0 || h <= 0) return null;
  const k = max / Math.max(w, h);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

function dataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/**
 * A picture file as an attachment (a data: URL), for models that can see. A picture bigger than
 * `maxPx` on its longest side (Settings › Models › Picture size limit) is shrunk first: the model sees
 * no more detail in a huge one, and it costs far more of the chat's context and time.
 */
async function readImage(f: File, maxPx = 0): Promise<Attachment> {
  const name = f.name || 'Pasted picture.png';
  if (maxPx > 0) {
    try {
      const bmp = await createImageBitmap(f);
      const size = shrinkTo(bmp.width, bmp.height, maxPx);
      if (size) {
        const canvas = new OffscreenCanvas(size.w, size.h);
        const g = canvas.getContext('2d');
        if (g) {
          g.imageSmoothingQuality = 'high';
          g.drawImage(bmp, 0, 0, size.w, size.h);
          bmp.close();
          // Photos stay JPEG (small); everything else becomes PNG (sharp text and screenshots).
          const type = f.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
          const blob = await canvas.convertToBlob({ type, quality: 0.9 });
          return { name, text: '', image: await dataUrl(blob) };
        }
      }
      bmp.close();
    } catch { /* kept as it is below */ }
  }
  return { name, text: '', image: await dataUrl(f) };
}

export async function readDropped(files: FileList | File[], maxPx = 0): Promise<{ added: Attachment[]; skipped: string[] }> {
  const added: Attachment[] = [];
  const skipped: string[] = [];
  for (const f of Array.from(files)) {
    try {
    if (IMAGE.test(f.name) || /^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type)) {
      if (f.size > IMAGE_LIMIT) { skipped.push(`${f.name} (pictures up to 10 MB)`); continue; }
      added.push(await readImage(f, maxPx));
      continue;
    }
    // Word, PowerPoint, Excel and PDF files: their text, read here in the window (see officeText.ts).
    if (OFFICE.test(f.name)) {
      if (f.size > OFFICE_FILE_LIMIT) { skipped.push(`${f.name} (Office files and PDFs up to 25 MB)`); continue; }
      try {
        added.push({ name: f.name, text: await officeText(f.name, new Uint8Array(await f.arrayBuffer())) });
      } catch (e) { skipped.push(`${f.name} (${e instanceof Error ? e.message.replace(/\.$/, '') : 'could not be read'})`); }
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
