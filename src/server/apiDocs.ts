// The Local server's short in-app docs: what each address does, and ready-to-copy examples. The
// examples never contain the real key (a screenshot or a shared snippet must not give it away): they
// read it from an LMZH_KEY environment variable, and the page says where to copy it from.

export type Endpoint = { method: 'GET' | 'POST'; path: string; what: string };

export const ENDPOINTS: Endpoint[] = [
  { method: 'GET', path: '/v1/models', what: 'The models loaded now.' },
  { method: 'POST', path: '/v1/chat/completions', what: 'Chat. Add "stream": true to get the reply word by word.' },
  { method: 'POST', path: '/v1/completions', what: 'Continue a plain text.' },
  { method: 'POST', path: '/v1/responses', what: 'Responses style (the basics), with streaming.' },
  { method: 'POST', path: '/v1/messages', what: 'Messages style, with streaming. The key also works in an x-api-key header.' },
  { method: 'POST', path: '/v1/embeddings', what: 'Turns text into numbers for search. Needs an embedding model.' },
  { method: 'GET', path: '/lmzh/v1/models', what: 'Every model in your model folders, and which are loaded.' },
  { method: 'POST', path: '/lmzh/v1/models/load', what: 'Loads a model (needs the key): {"model": "name"}. "alongside": true keeps the loaded one too.' },
  { method: 'POST', path: '/lmzh/v1/models/unload', what: 'Unloads a model (needs the key): {"model": "name"}, or every model with {}.' },
  { method: 'POST', path: '/lmzh/v1/choose', what: 'The model picks one of your options: {"question": "…", "options": ["a", "b"]}.' },
  { method: 'POST', path: '/lmzh/v1/downloads', what: 'Downloads a model from Hugging Face. Needs "Let programs download models" on, Internet access on and the key.' },
  { method: 'GET', path: '/lmzh/v1/downloads', what: 'How the downloads are going.' },
];

export type Lang = 'curl' | 'python' | 'js';
export const LANGS: { id: Lang; label: string }[] = [{ id: 'curl', label: 'curl' }, { id: 'python', label: 'Python' }, { id: 'js', label: 'JavaScript' }];

export type Example = { id: string; title: string; note?: string };
export const EXAMPLES: Example[] = [
  { id: 'chat', title: 'Chat' },
  { id: 'stream', title: 'Chat, word by word' },
  { id: 'choose', title: 'Pick one option' },
  { id: 'memory', title: 'Remember a conversation', note: 'Needs "Remember conversations" on (More options). Send only the new message each time.' },
];

/**
 * One example as text. `base` is the server's address without /v1 (http://127.0.0.1:7020), `model`
 * a loaded model's name (or a placeholder), `key` whether the key is required.
 */
export function example(id: string, lang: Lang, base: string, model: string, key: boolean): string {
  const m = JSON.stringify(model || 'your-model');
  const bearer = key ? lang === 'curl' ? ' \\\n  -H "Authorization: Bearer $LMZH_KEY"' : '' : '';
  const pyHead = key ? `headers = {"Authorization": "Bearer " + os.environ["LMZH_KEY"]}` : 'headers = {}';
  const jsHead = key ? `const headers = { 'Content-Type': 'application/json', Authorization: \`Bearer \${process.env.LMZH_KEY}\` };` : "const headers = { 'Content-Type': 'application/json' };";
  const curl = (path: string, body: string) => `curl ${base}${path}${bearer} \\\n  -H "Content-Type: application/json" \\\n  -d '${body}'`;
  const py = (path: string, body: string, read: string) => `import os, requests\n\n${pyHead}\nr = requests.post("${base}${path}", headers=headers, json=${body})\n${read}`;
  const js = (path: string, body: string, read: string) => `${jsHead}\nconst r = await globalThis.fetch('${base}${path}', { method: 'POST', headers, body: JSON.stringify(${body}) });\n${read}`;
  if (id === 'choose') {
    const body = `{"model": ${m}, "question": "Is this review positive or negative? I loved it.", "options": ["positive", "negative"]}`;
    if (lang === 'curl') return curl('/lmzh/v1/choose', body);
    if (lang === 'python') return py('/lmzh/v1/choose', pyObj(body), 'print(r.json()["choice"])');
    return js('/lmzh/v1/choose', body, 'console.log((await r.json()).choice);');
  }
  if (id === 'memory') {
    const body = `{"model": ${m}, "conversation": "notes-1", "messages": [{"role": "user", "content": "My name is Sam."}]}`;
    if (lang === 'curl') return curl('/v1/chat/completions', body);
    if (lang === 'python') return py('/v1/chat/completions', pyObj(body), 'print(r.json()["choices"][0]["message"]["content"])');
    return js('/v1/chat/completions', body, 'console.log((await r.json()).choices[0].message.content);');
  }
  const stream = id === 'stream';
  const body = `{"model": ${m}, "messages": [{"role": "user", "content": "Say hello in three words."}]${stream ? ', "stream": true' : ''}}`;
  if (lang === 'curl') return curl('/v1/chat/completions', body).replace("curl ", stream ? 'curl -N ' : 'curl ');
  if (lang === 'python') {
    if (!stream) return py('/v1/chat/completions', pyObj(body), 'print(r.json()["choices"][0]["message"]["content"])');
    return `import os, json, requests\n\n${pyHead}\nr = requests.post("${base}/v1/chat/completions", headers=headers, json=${pyObj(body)}, stream=True)\nfor line in r.iter_lines():\n    if line.startswith(b"data: ") and line != b"data: [DONE]":\n        part = json.loads(line[6:])["choices"][0]["delta"].get("content") or ""\n        print(part, end="", flush=True)`;
  }
  if (!stream) return js('/v1/chat/completions', body, 'console.log((await r.json()).choices[0].message.content);');
  return `${jsHead}\nconst r = await globalThis.fetch('${base}/v1/chat/completions', { method: 'POST', headers, body: JSON.stringify(${body}) });\nconst reader = r.body.getReader();\nconst text = new TextDecoder();\nfor (;;) {\n  const { done, value } = await reader.read();\n  if (done) break;\n  for (const line of text.decode(value).split('\\n')) {\n    if (line.startsWith('data: ') && line !== 'data: [DONE]') process.stdout.write(JSON.parse(line.slice(6)).choices[0].delta.content ?? '');\n  }\n}`;
}

/** JSON written as a Python value (true/false/null become True/False/None). */
function pyObj(json: string): string {
  return json.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None');
}

/** How to set the key for the examples, on Windows (PowerShell). */
export const KEY_HINT = 'The examples read it from LMZH_KEY: copy the key above, then in PowerShell $env:LMZH_KEY = "<the key>", or in Git Bash export LMZH_KEY="<the key>". The curl examples are written for Git Bash.';

export type LogLevel = 'all' | 'info' | 'warn' | 'error';
/** A raw engine log line's level, from llama.cpp's own mark (" I ", " W ", " E ", " D "), else guessed from its words. */
export function lineLevel(line: string): 'debug' | 'info' | 'warn' | 'error' {
  const m = line.match(/^\s*[\d.:]+\s+([DIWE])\s/);
  if (m) return ({ D: 'debug', I: 'info', W: 'warn', E: 'error' } as const)[m[1] as 'D' | 'I' | 'W' | 'E'];
  if (/\berror\b|failed|cannot|unable|out of memory/i.test(line)) return 'error';
  if (/\bwarn(ing)?\b/i.test(line)) return 'warn';
  return 'info';
}
/** True when a line shows at the chosen level: Errors only errors, Warnings also warnings, Info everything but debug. */
export function showLine(line: string, level: LogLevel): boolean {
  if (level === 'all') return true;
  const l = lineLevel(line);
  if (level === 'error') return l === 'error';
  if (level === 'warn') return l === 'error' || l === 'warn';
  return l !== 'debug';
}
