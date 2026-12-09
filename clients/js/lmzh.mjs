#!/usr/bin/env node
// LMZH client and command-line tool for the LMZH local server (Node 18+, no packages needed).
// Talks only to LMZH's local server on this computer (127.0.0.1 by default). Turn the server on in
// LMZH -> Local server, and copy its API key from there.
//
// Command line:
//   node lmzh.mjs models
//   node lmzh.mjs chat "Write a haiku about rain"
//   node lmzh.mjs chat "Name a city" --schema city.json      (the answer follows a JSON Schema)
//   node lmzh.mjs chat "Hi" --model "Qwen3.5 9B"             (a model kept loaded alongside)
// Key and port: --key and --port, or the LMZH_API_KEY and LMZH_PORT environment variables.
//
// In code:
//   import { Client } from './lmzh.mjs';
//   const client = new Client({ key: '...' });
//   console.log(await client.chat('Hello!'));
//   for await (const piece of client.stream('Tell a story')) process.stdout.write(piece);
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_PORT = 7020;

export class LmzhError extends Error {}

export class Client {
  constructor({ key, port, host = '127.0.0.1' } = {}) {
    this.key = key ?? process.env.LMZH_API_KEY ?? '';
    this.port = Number(port || process.env.LMZH_PORT || DEFAULT_PORT);
    this.base = `http://${host}:${this.port}/v1`;
  }

  async #request(path, body) {
    let res;
    try {
      res = await fetch(this.base + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', ...(this.key ? { Authorization: `Bearer ${this.key}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new LmzhError(`LMZH's local server is not running on port ${this.port}. Turn it on in LMZH -> Local server.`);
    }
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      throw new LmzhError(j?.error?.message || `The server answered ${res.status}.`);
    }
    return res;
  }

  /** The loaded models: the one chats use first, then any kept loaded alongside it. */
  async models() {
    const j = await (await this.#request('/models')).json();
    return j.data.map((m) => m.id);
  }

  #body(input, { model, system, schema, json, think = true, ...options } = {}, stream = false) {
    let messages = typeof input === 'string' ? [{ role: 'user', content: input }] : [...input];
    if (system) messages = [{ role: 'system', content: system }, ...messages];
    return {
      messages, stream, ...options,
      ...(model ? { model } : {}),
      ...(think === false ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } } }
        : json ? { response_format: { type: 'json_object' } } : {}),
    };
  }

  /** Asks the model and returns the whole answer. `schema` makes it JSON that follows the schema. */
  async chat(input, options = {}) {
    const j = await (await this.#request('/chat/completions', this.#body(input, options))).json();
    return j.choices[0].message.content ?? '';
  }

  /** Asks the model and gives the answer piece by piece as it is written. */
  async *stream(input, options = {}) {
    const res = await this.#request('/chat/completions', this.#body(input, options, true));
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        try {
          const piece = JSON.parse(data).choices?.[0]?.delta?.content;
          if (piece) yield piece;
        } catch { /* a partial line: skipped */ }
      }
    }
  }
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const name = a.slice(2);
      if (name === 'json') out.json = true;
      else if (name === 'no-think') out.noThink = true;
      else out[name] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

async function main(argv) {
  const a = parseArgs(argv);
  const [command, prompt] = a._;
  if (!['models', 'chat'].includes(command) || (command === 'chat' && prompt === undefined)) {
    console.error('Use: lmzh models | lmzh chat "prompt" [--model NAME] [--system TEXT] [--schema FILE] [--json] [--no-think] [--temperature N] [--max-tokens N] [--key KEY] [--port N] [--host HOST]');
    return 2;
  }
  const client = new Client({ key: a.key, port: a.port, host: a.host });
  try {
    if (command === 'models') { for (const m of await client.models()) console.log(m); return 0; }
    const text = prompt === '-' ? readFileSync(0, 'utf8') : prompt;
    const options = {
      model: a.model, system: a.system, json: a.json, think: !a.noThink,
      ...(a.schema ? { schema: JSON.parse(readFileSync(a.schema, 'utf8')) } : {}),
      ...(a.temperature ? { temperature: Number(a.temperature) } : {}),
      ...(a['max-tokens'] ? { max_tokens: Number(a['max-tokens']) } : {}),
    };
    for await (const piece of client.stream(text, options)) process.stdout.write(piece);
    process.stdout.write('\n');
    return 0;
  } catch (e) {
    console.error(`lmzh: ${e.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
