// Markdown to safe HTML. Code blocks get a language label and a Copy button.
// DOMPurify removes anything that could run code; the page's CSP blocks outside images.
import { memo, useMemo, type MouseEvent } from 'react';
import { Marked } from 'marked';
import DOMPurify from 'dompurify';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// HTML written in an answer is shown as text, except a few plain formatting tags with no attributes.
// (Raw HTML could restyle or cover LMZH's own buttons, such as "Allow" on a tool question.)
const PLAIN_TAG = /^<\/?(br|b|i|u|s|em|strong|sub|sup|kbd|mark|small|del|ins)\s*\/?>$/i;

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    // Answers never show pictures: a picture could imitate LMZH's own buttons. Its text is shown instead.
    image({ text }) {
      return text ? `[picture: ${esc(text)}]` : '[picture]';
    },
    html({ text }) {
      return PLAIN_TAG.test(text.trim()) ? text : esc(text);
    },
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
    () => DOMPurify.sanitize(marked.parse(text, { async: false }) as string, {
      ADD_ATTR: ['data-copy'],
      FORBID_TAGS: ['style', 'form', 'input', 'textarea', 'select', 'option', 'dialog', 'iframe', 'object', 'embed'],
      FORBID_ATTR: ['style'],
    }),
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
