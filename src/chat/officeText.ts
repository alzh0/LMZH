// Text from Office files and PDFs dropped or pasted into a chat, read in the window (the sandboxed part of
// LMZH, with no access to files or the network). DOCX, PPTX and XLSX are zip files of XML: fflate opens
// them (only the parts holding text, each size-checked before it is unpacked, so a "zip bomb" cannot fill
// memory) and the small readers below take the words out. PDFs are read by unpdf (Mozilla's pdf.js).
import { unzipSync } from 'fflate';

export const OFFICE = /\.(docx|pptx|xlsx|pdf)$/i;
export const OFFICE_FILE_LIMIT = 25 * 1024 * 1024; // the file itself
const ENTRY_LIMIT = 40 * 1024 * 1024;              // one unpacked part
const TOTAL_LIMIT = 120 * 1024 * 1024;             // all unpacked parts together
export const TEXT_LIMIT = 2_000_000;               // characters of text kept from one file

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** XML text to plain text: the five named entities and numeric ones. */
export function unxml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (_m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e];
    const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

/** Unpacks only the parts `want(name)` asks for, refusing parts or totals over the limits. */
export function unzipParts(bytes: Uint8Array, want: (name: string) => boolean): Record<string, string> {
  let total = 0;
  let tooBig = '';
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!want(f.name)) return false;
      if (f.originalSize > ENTRY_LIMIT || total + f.originalSize > TOTAL_LIMIT) { tooBig = f.name; return false; }
      total += f.originalSize;
      return true;
    },
  });
  if (tooBig) throw new Error('This file unpacks to far more than its size: it was not read.');
  const dec = new TextDecoder('utf-8');
  const out: Record<string, string> = {};
  for (const [name, data] of Object.entries(files)) out[name] = dec.decode(data);
  return out;
}

/** The paragraphs of one Word or PowerPoint XML part: runs of text, tabs and line breaks. */
function paragraphs(xml: string, p: string, t: string): string[] {
  const out: string[] = [];
  const pRe = new RegExp(`<${p}(?:\\s[^>]*)?>([\\s\\S]*?)</${p}>`, 'g');
  const tRe = new RegExp(`<${t}(?:\\s[^>]*)?>([^<]*)</${t}>|<(?:w|a):(tab|br)\\b[^>]*/>`, 'g');
  for (const m of xml.matchAll(pRe)) {
    let line = '';
    for (const r of m[1].matchAll(tRe)) line += r[1] !== undefined ? unxml(r[1]) : r[2] === 'tab' ? '\t' : '\n';
    out.push(line);
  }
  return out;
}

export function docxText(bytes: Uint8Array): string {
  const parts = unzipParts(bytes, (n) => n === 'word/document.xml' || /^word\/(footnotes|endnotes)\.xml$/.test(n));
  if (!parts['word/document.xml']) throw new Error('This is not a Word document (no word/document.xml).');
  const body = paragraphs(parts['word/document.xml'], 'w:p', 'w:t').join('\n');
  const notes = ['word/footnotes.xml', 'word/endnotes.xml'].filter((n) => parts[n]).map((n) => paragraphs(parts[n], 'w:p', 'w:t').join('\n').trim()).filter(Boolean);
  return [body, ...notes.map((x) => `Notes:\n${x}`)].join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function pptxText(bytes: Uint8Array): string {
  const parts = unzipParts(bytes, (n) => /^ppt\/slides\/slide\d{1,4}\.xml$/.test(n) || /^ppt\/notesSlides\/notesSlide\d{1,4}\.xml$/.test(n));
  const num = (n: string) => Number((n.match(/(\d+)\.xml$/) || [0, 0])[1]);
  const slides = Object.keys(parts).filter((n) => n.startsWith('ppt/slides/')).sort((a, b) => num(a) - num(b));
  if (!slides.length) throw new Error('This is not a PowerPoint file (no slides).');
  return slides.map((n) => {
    const text = paragraphs(parts[n], 'a:p', 'a:t').filter((l) => l.trim()).join('\n');
    const note = parts[`ppt/notesSlides/notesSlide${num(n)}.xml`];
    const notes = note ? paragraphs(note, 'a:p', 'a:t').filter((l) => l.trim() && !/^\d+$/.test(l.trim())).join('\n') : '';
    return `Slide ${num(n)}:\n${text}${notes ? `\nSpeaker notes: ${notes}` : ''}`;
  }).join('\n\n');
}

/** A cell reference's column number (A = 0, Z = 25, AA = 26). */
function colOf(ref: string): number {
  const letters = (ref.match(/^[A-Z]{1,3}/) || [''])[0];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

export function xlsxText(bytes: Uint8Array, maxCells = 200_000): string {
  const parts = unzipParts(bytes, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d{1,4}\.xml$/.test(n));
  if (!parts['xl/workbook.xml']) throw new Error('This is not an Excel workbook (no xl/workbook.xml).');
  const shared = [...(parts['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => [...m[1].matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => unxml(t[1])).join(''));
  const rels = Object.fromEntries([...(parts['xl/_rels/workbook.xml.rels'] || '').matchAll(/<Relationship\b[^>]*>/g)].map((m) => {
    const id = (m[0].match(/\bId="([^"]*)"/) || [])[1];
    const target = (m[0].match(/\bTarget="([^"]*)"/) || [])[1];
    return [id, target];
  }));
  const sheets = [...parts['xl/workbook.xml'].matchAll(/<sheet\b[^>]*>/g)].map((m) => ({
    name: unxml((m[0].match(/\bname="([^"]*)"/) || [])[1] || 'Sheet'),
    file: `xl/${String(rels[(m[0].match(/\br:id="([^"]*)"/) || [])[1] || ''] || '').replace(/^\/?xl\//, '')}`,
  }));
  let cells = 0;
  const out: string[] = [];
  for (const sh of sheets) {
    const xml = parts[sh.file];
    if (!xml) continue;
    const rows: string[] = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const line: string[] = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        if (++cells > maxCells) break;
        const attrs = c[1];
        const inner = c[2] || '';
        const ref = (attrs.match(/\br="([A-Z]{1,3}\d+)"/) || [])[1] || '';
        const type = (attrs.match(/\bt="(\w+)"/) || [])[1] || 'n';
        const v = unxml((inner.match(/<v>([^<]*)<\/v>/) || [])[1] || '');
        const text = type === 's' ? (shared[Number(v)] ?? '')
          : type === 'inlineStr' ? [...inner.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => unxml(t[1])).join('')
            : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v;
        const col = ref ? colOf(ref) : line.length;
        while (line.length < col) line.push('');
        line[col] = text.replace(/[\t\r\n]+/g, ' ');
      }
      if (line.some((x) => x)) rows.push(line.join('\t').replace(/\t+$/, ''));
      if (cells > maxCells) break;
    }
    out.push(`Sheet "${sh.name}":\n${rows.join('\n')}`);
    if (cells > maxCells) { out.push(`(stopped after ${maxCells} cells)`); break; }
  }
  return out.join('\n\n');
}

export async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  // pdf.js options: never build code from the file's font programs, no system or web fonts (text only).
  const pdf = await getDocumentProxy(bytes, { isEvalSupported: false, disableFontFace: true, useSystemFonts: false } as never);
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = Array.isArray(text) ? text : [String(text)];
    const body = pages.map((t, i) => `Page ${i + 1}:\n${String(t).trim()}`).join('\n\n');
    if (!pages.some((t) => String(t).trim())) throw new Error('This PDF has no text to read (it may be scanned pictures of pages).');
    return body;
  } finally { (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => {}); }
}

/** The text of an Office file or PDF, cut to TEXT_LIMIT characters (with a note when it was cut). */
export async function officeText(name: string, bytes: Uint8Array): Promise<string> {
  const ext = (name.match(OFFICE) || [])[1]?.toLowerCase();
  const text = ext === 'docx' ? docxText(bytes) : ext === 'pptx' ? pptxText(bytes) : ext === 'xlsx' ? xlsxText(bytes) : ext === 'pdf' ? await pdfText(bytes) : '';
  if (!text.trim()) throw new Error('No text was found in it.');
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}\n\n(The rest of the file was left out: it is very long.)` : text;
}
