// Markdown to safe HTML. Code blocks get a language label and a Copy button.
// DOMPurify removes anything that could run code; the page's CSP blocks outside images.
import { memo, useMemo, type MouseEvent } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    code({ text, lang }) {
      const label = esc((lang || 'text').split(/\s/)[0]);
      return `<div class="codeblock"><div class="codehead"><span>${label}</span>`
        + `<button class="copy" data-copy="1" type="button">Copy</button></div>`
        + `<pre><code>${esc(text)}</code></pre></div>`;
    },
  },
});

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const html = useMemo(
    () => DOMPurify.sanitize(marked.parse(text, { async: false }) as string, { ADD_ATTR: ['data-copy'] }),
    [text],
  );

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const link = target.closest('a');
    if (link) { e.preventDefault(); return; } // links never open anything (offline)
    const btn = target.closest<HTMLButtonElement>('button[data-copy]');
    if (!btn) return;
    const code = btn.closest('.codeblock')?.querySelector('code')?.textContent ?? '';
    window.lmzh.copy(code).then(() => {
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1400);
    });
  };

  return <div className="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />;
});
