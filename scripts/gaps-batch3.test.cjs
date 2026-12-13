// The Local server and API: the key (Bearer and x-api-key), web pages refused, pictures only as data:
// URLs, the new endpoints passed to the engine, embeddings only from an embedding model, "Remember
// conversations" (chat and Responses, normal and streamed), thinking kept in the text when asked,
// load on request (only the user's own models, one at a time, unloaded when idle), the management
// requests (downloads need the key and Internet access), "pick one option", the engine log reader,
// "Edit as JSON" for tool servers, the in-app examples (never the real key) and staying open in the tray.
// Fake engines answer on 127.0.0.1; nothing here loads a model or goes online.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { registerHooks } = require('node:module');

registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec)) return next(`${spec}.ts`, ctx);
      throw e;
    }
  },
});
const src = (f) => import(pathToFileURL(path.join(__dirname, '..', 'src', f)).href);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-gaps3-'));
require.cache[require.resolve('electron')] = { id: 'electron', filename: 'electron', loaded: true, exports: { app: { getPath: () => tmp } } };
const settings = require('../electron/settings.cjs');
const engine = require('../electron/engine.cjs');
const slots = require('../electron/slots.cjs');
const serverModels = require('../electron/serverModels.cjs');
const memory = require('../electron/serverMemory.cjs');
const apiServer = require('../electron/apiServer.cjs');
const mcpJson = require('../electron/mcpJson.cjs');
const engineLog = require('../electron/engineLog.cjs');

const KEY = 'lmzh-test-key-0123456789';

// ---- A fake engine (llama-server stand-in) on 127.0.0.1, and a fake set of loaded models ----
const seen = []; // every request the fake engine got: { path, auth, body }
let nextResp = 0;
let chooseAnswer = null; // what the fake model answers to a "pick one option" request
const fake = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    seen.push({ path: req.url, auth: req.headers.authorization, body });
    const sse = (events) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const e of events) res.write(`${e.event ? `event: ${e.event}\n` : ''}data: ${typeof e.data === 'string' ? e.data : JSON.stringify(e.data)}\n\n`);
      res.end();
    };
    const json = (v) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.url === '/v1/chat/completions') {
      if (body.response_format) return json({ choices: [{ message: { role: 'assistant', content: chooseAnswer ?? JSON.stringify({ choice: body.response_format.json_schema.schema.properties.choice.enum[1] }) } }] });
      const n = body.messages.filter((m) => m.role === 'user').length;
      if (body.stream) return sse([{ data: { choices: [{ delta: { content: `Ans` } }] } }, { data: { choices: [{ delta: { content: `wer ${n}` } }] } }, { data: '[DONE]' }]);
      return json({ choices: [{ message: { role: 'assistant', content: `Answer ${n}`, reasoning_content: 'hmm' } }] });
    }
    if (req.url === '/v1/responses') {
      const id = `resp_${++nextResp}`;
      const output = [{ type: 'reasoning', summary: [] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `R${nextResp}` }] }];
      if (body.stream) return sse([{ event: 'response.created', data: { type: 'response.created', response: { id } } },
        { event: 'response.completed', data: { type: 'response.completed', response: { id, output } } }]);
      return json({ id, object: 'response', output });
    }
    if (req.url === '/v1/messages') return json({ type: 'message', role: 'assistant', content: [{ type: 'text', text: 'hi' }] });
    if (req.url === '/v1/embeddings') return json({ data: [{ embedding: [0.1, 0.2] }] });
    res.writeHead(404); res.end('{}');
  });
});
let fakePort = 0;

const world = { main: null, extras: [] };
const st = (name, file, extra = {}) => ({ status: 'ready', model: name, file, port: fakePort, key: `engine-key-${name}`, embedding: false, ...extra });
const MODELS = [
  { name: 'Tiny Chat', file: path.join(tmp, 'models', 'Tiny-Chat-Q4_K_M.gguf'), size: 1e8, quant: 'Q4_K_M', info: { sizeLabel: '0.5B' } },
  { name: 'Other Chat', file: path.join(tmp, 'models', 'Other-Chat-Q8_0.gguf'), size: 2e8, quant: 'Q8_0', info: {} },
  { name: 'Twin', file: path.join(tmp, 'models', 'Twin-A.gguf'), size: 1e8, info: {} },
  { name: 'Twin', file: path.join(tmp, 'models', 'Twin-B.gguf'), size: 1e8, info: {} },
  { name: 'Embed Small', file: path.join(tmp, 'models', 'embed-small-f16.gguf'), size: 5e7, info: { embedding: true } },
];
const loads = [];
const discoverCalls = [];
engine.status = () => world.main || { status: 'idle', model: '', file: '', idleUnloaded: null };
engine.load = async (_logs, args) => { loads.push(['main', path.basename(args.file)]); world.main = st(args.name, args.file, { embedding: !!args.embedding }); return world.main; };
engine.unload = async () => { world.main = null; };
slots.ready = () => [world.main, ...world.extras].filter((s) => s && s.status === 'ready');
slots.find = (name) => slots.ready().find((s) => s.model.toLowerCase() === String(name).toLowerCase() || path.basename(s.file).toLowerCase() === String(name).toLowerCase()) || null;
slots.list = () => world.extras.map((s) => ({ file: s.file, name: s.model, status: s.status, embedding: s.embedding }));
slots.load = async (_logs, args) => { loads.push(['extra', path.basename(args.file)]); const s = st(args.name, args.file, { embedding: !!args.embedding }); world.extras.push(s); return { file: s.file, name: s.model, status: 'ready' }; };
slots.unload = async (file) => { world.extras = world.extras.filter((s) => s.file !== file); };
slots.unloadAll = async () => { world.extras = []; };
const fakeDiscover = {
  list: () => [{ id: 7, repo: 'a/b', name: 'b-Q4', total: 10, received: 5, state: 'error', error: 'Already in C:\\secret\\models', folder: 'C:\\secret\\models', speed: 2 }],
  files: async (repo) => { discoverCalls.push(['files', repo]); return { license: 'apache-2.0', groups: [{ name: 'b-Q4_K_M', kind: 'model', size: 4e9, files: [{ name: 'b-Q4_K_M.gguf' }] }] }; },
  download: async (repo, group, folder) => { discoverCalls.push(['download', repo, group.name, folder]); return { id: 8, repo, name: group.name, total: 4e9, received: 0, state: 'downloading', error: '', folder, speed: 0 }; },
};
serverModels._setDeps({
  list: () => MODELS, args: (m) => ({ name: m.name, file: m.file, embedding: !!m.info?.embedding }),
  engine, slots, colibri: { active: () => false }, logs: tmp, discover: fakeDiscover,
});

let base = '';
const call = async (p, { method = 'POST', body, headers = {}, key = KEY } = {}) => {
  const r = await fetch(`${base}${p}`, { method, headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* a stream */ }
  return { status: r.status, json, text };
};
const setServer = (patch) => settings.update({ server: { ...(settings.get().server || {}), ...patch } });

test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  fakePort = fake.address().port;
  const free = await new Promise((r) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
  setServer({ key: KEY, requireKey: true, port: free, portChosen: true });
  const s = await apiServer.start();
  assert.ok(s.running, s.error);
  base = `http://127.0.0.1:${s.activePort}`;
});
test.after(async () => {
  await apiServer.stop();
  fake.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});
test.beforeEach(() => {
  world.main = st('Main Model', path.join(tmp, 'models', 'Main.gguf'));
  world.extras = [];
  seen.length = 0;
  loads.length = 0;
  chooseAnswer = null;
  setServer({ requireKey: true, memory: false, separateThinking: true, loadOnRequest: true, allowDownloads: false });
  serverModels._setDeps({
    list: () => MODELS, args: (m) => ({ name: m.name, file: m.file, embedding: !!m.info?.embedding }),
    engine, slots, colibri: { active: () => false }, logs: tmp, discover: fakeDiscover,
  });
});

test('defaults: load on request on, thinking separate, memory and keep running off', () => {
  const s = apiServer.status();
  assert.strictEqual(s.loadOnRequest, true);
  assert.strictEqual(s.requestIdleMin, 30);
  assert.strictEqual(s.separateThinking, true);
  assert.strictEqual(s.keepRunning, false);
  setServer({ memory: undefined });
  assert.strictEqual(apiServer.status().memory, false);
});

test('the key: Bearer or x-api-key; web pages refused; wrong key refused', async () => {
  assert.strictEqual((await call('/v1/messages', { body: { model: 'x', messages: [] }, key: '' })).status, 401);
  assert.strictEqual((await call('/v1/messages', { body: {}, key: 'wrong' })).status, 401);
  const viaHeader = await call('/v1/messages', { body: { messages: [{ role: 'user', content: 'hi' }], max_tokens: 10 }, key: '', headers: { 'x-api-key': KEY } });
  assert.strictEqual(viaHeader.status, 200);
  assert.strictEqual(viaHeader.json.content[0].text, 'hi');
  // Passed on with the engine's own private key, never the program's.
  assert.strictEqual(seen.at(-1).auth, 'Bearer engine-key-Main Model');
  assert.strictEqual((await call('/v1/messages', { body: {}, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.strictEqual((await call('/v1/nope', { body: {} })).status, 404);
  assert.strictEqual((await call('/v1/chat/completions', { body: '[1,2]' })).status, 400);
});

test('pictures and files only as data: URLs, in every request style; a tool call\'s own input is not a picture', () => {
  const { remoteMedia } = apiServer._test;
  const remote = 'https://example.com/a.png';
  assert.ok(remoteMedia({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: remote } }] }] }));
  assert.ok(remoteMedia({ messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: remote } }] }] }));
  assert.ok(remoteMedia({ input: [{ role: 'user', content: [{ type: 'input_image', image_url: remote }] }] }));
  assert.ok(remoteMedia({ input: [{ role: 'user', content: [{ type: 'input_file', file_url: remote }] }] }));
  assert.ok(remoteMedia({ messages: [{ role: 'user', content: [{ type: 'tool_result', content: [{ type: 'image', source: { type: 'url', url: remote } }] }] }] }));
  assert.ok(!remoteMedia({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] }] }));
  assert.ok(!remoteMedia({ messages: [{ role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'open', input: { url: remote } }] }] }));
  assert.ok(!remoteMedia({ input: [{ type: 'function_call', name: 'open', arguments: `{"url":"${remote}"}` }] }));
  assert.ok(!remoteMedia({ tools: [{ name: 'open', input_schema: { type: 'object', properties: { url: { type: 'string', default: remote } } } }] }));
  // Nested deeper than any real request: refused (never searched without end).
  let deep = { url: 'data:x' };
  for (let i = 0; i < 20; i++) deep = { a: deep };
  assert.ok(remoteMedia(deep));
});

test('a remote picture is refused before anything reaches the engine', async () => {
  const r = await call('/v1/messages', { body: { messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://example.com/x.png' } }] }] } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(seen.length, 0);
});

test('Responses and Messages are passed on; embeddings need an embedding model', async () => {
  const r = await call('/v1/responses', { body: { input: 'hello' } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(seen.at(-1).path, '/v1/responses');
  assert.strictEqual(seen.at(-1).body.input, 'hello'); // memory off: the request is passed on as it came
  const none = await call('/v1/embeddings', { body: { input: 'x' } });
  assert.strictEqual(none.status, 400);
  assert.match(none.json.error.message, /embedding model/);
  world.extras.push(st('Embed Small', MODELS[4].file, { embedding: true }));
  const ok = await call('/v1/embeddings', { body: { input: 'x' } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(seen.at(-1).auth, 'Bearer engine-key-Embed Small');
});

test('"Send thinking separately" off: the engine is asked to keep thinking in the text', async () => {
  await call('/v1/chat/completions', { body: { messages: [{ role: 'user', content: 'hi' }] } });
  assert.strictEqual(seen.at(-1).body.reasoning_format, undefined); // on (the default): untouched
  setServer({ separateThinking: false });
  await call('/v1/chat/completions', { body: { messages: [{ role: 'user', content: 'hi' }] } });
  assert.strictEqual(seen.at(-1).body.reasoning_format, 'none');
  await call('/v1/chat/completions', { body: { messages: [{ role: 'user', content: 'hi' }], reasoning_format: 'deepseek' } });
  assert.strictEqual(seen.at(-1).body.reasoning_format, 'deepseek'); // a program's own choice wins
});

test('Remember conversations: off refuses ids; on, chat keeps the history (normal and streamed)', async () => {
  const off = await call('/v1/chat/completions', { body: { conversation: 'c1', messages: [{ role: 'user', content: 'one' }] } });
  assert.strictEqual(off.status, 400);
  assert.strictEqual((await call('/v1/responses', { body: { previous_response_id: 'resp_1', input: 'x' } })).status, 400);
  setServer({ memory: true });
  memory.clear();
  assert.strictEqual((await call('/v1/chat/completions', { body: { conversation: 'bad id!', messages: [] } })).status, 400);
  const a = await call('/v1/chat/completions', { body: { conversation: 'c1', messages: [{ role: 'user', content: 'one' }] } });
  assert.strictEqual(a.json.choices[0].message.content, 'Answer 1');
  assert.strictEqual(seen.at(-1).body.conversation, undefined); // LMZH's own field is not passed on
  await call('/v1/chat/completions', { body: { conversation: 'c1', messages: [{ role: 'user', content: 'two' }] } });
  assert.deepStrictEqual(seen.at(-1).body.messages.map((m) => `${m.role}:${m.content}`), ['user:one', 'assistant:Answer 1', 'user:two']);
  // Streamed: the pieces are joined into the remembered answer.
  const s = await call('/v1/chat/completions', { body: { conversation: 'c1', stream: true, messages: [{ role: 'user', content: 'three' }] } });
  assert.match(s.text, /data: /);
  await call('/v1/chat/completions', { body: { conversation: 'c1', messages: [{ role: 'user', content: 'four' }] } });
  assert.deepStrictEqual(seen.at(-1).body.messages.map((m) => m.content), ['one', 'Answer 1', 'two', 'Answer 2', 'three', 'Answer 3', 'four']);
  assert.ok(apiServer.status().remembered >= 1);
  apiServer.forget();
  assert.strictEqual(apiServer.status().remembered, 0);
});

test('Remember conversations: Responses chain by previous_response_id (normal and streamed), thinking not kept', async () => {
  setServer({ memory: true });
  memory.clear();
  const a = await call('/v1/responses', { body: { input: 'q1' } });
  const id1 = a.json.id;
  const b = await call('/v1/responses', { body: { previous_response_id: id1, input: 'q2', stream: true } });
  assert.match(b.text, /response.completed/);
  const sent = seen.at(-1).body.input;
  assert.deepStrictEqual(sent[0], { role: 'user', content: 'q1' });
  assert.deepStrictEqual(sent[1], { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `R${id1.split('_')[1]}` }] });
  assert.strictEqual(sent.some((x) => x.type === 'reasoning'), false);
  assert.deepStrictEqual(sent[2], { role: 'user', content: 'q2' });
  assert.strictEqual(seen.at(-1).body.previous_response_id, undefined);
  const id2 = `resp_${nextResp}`;
  await call('/v1/responses', { body: { previous_response_id: id2, input: 'q3' } });
  assert.strictEqual(seen.at(-1).body.input.length, 5);
  const unknown = await call('/v1/responses', { body: { previous_response_id: 'resp_999', input: 'x' } });
  assert.strictEqual(unknown.status, 404);
  assert.strictEqual((await call('/v1/responses', { body: { previous_response_id: id2, conversation: 'c', input: 'x' } })).status, 400);
  // Turning the setting off forgets everything; stopping the server does too (tested in the memory test).
  await apiServer.configure({ memory: false });
  assert.strictEqual(memory.count(), 0);
});

test('the memory store: at most 100 conversations, oldest forgotten first, long ones cut from the start', () => {
  memory.clear();
  for (let i = 0; i < 105; i++) memory.chatSave(`c${i}`, [{ role: 'user', content: 'x' }], { role: 'assistant', content: 'y' });
  assert.strictEqual(memory.count(), memory.MAX_CONVERSATIONS);
  assert.deepStrictEqual(memory.chatMessages('c0', []), []); // the oldest went first
  assert.strictEqual(memory.chatMessages('c104', []).length, 2);
  memory.clear();
  for (let i = 0; i < 300; i++) memory.chatSave('long', [{ role: 'user', content: `m${i}` }], { role: 'assistant', content: 'ok' });
  const kept = memory.chatMessages('long', []);
  assert.strictEqual(kept.length, memory.MAX_ITEMS);
  assert.strictEqual(kept.at(-1).content, 'ok');
  assert.strictEqual(memory.validId('a'.repeat(129)), false);
  assert.strictEqual(memory.validId('../x'), false);
  memory.clear();
});

test('load on request: only models in the user\'s folders, by name or file name, one at a time', async () => {
  world.main = null;
  const r = await call('/v1/chat/completions', { body: { model: 'Tiny-Chat-Q4_K_M', messages: [{ role: 'user', content: 'hi' }] } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(loads, [['main', 'Tiny-Chat-Q4_K_M.gguf']]);
  assert.strictEqual(seen.at(-1).auth, 'Bearer engine-key-Tiny Chat');
  assert.strictEqual(serverModels.requested().file, MODELS[0].file);
  // A second model: the first one loaded on request goes, the new one takes its place.
  await call('/v1/chat/completions', { body: { model: 'Other Chat', messages: [{ role: 'user', content: 'hi' }] } });
  assert.deepStrictEqual(loads.map((l) => l[1]), ['Tiny-Chat-Q4_K_M.gguf', 'Other-Chat-Q8_0.gguf']);
  assert.deepStrictEqual(slots.ready().map((s) => s.model), ['Other Chat']);
  // Never a file outside the user's folders, whatever path is sent.
  loads.length = 0;
  const outside = await call('/v1/chat/completions', { body: { model: 'C:\\Windows\\evil.gguf', messages: [] } });
  assert.strictEqual(loads.length, 0);
  assert.strictEqual(outside.status, 200); // answered by the loaded model, as before load on request
  // Two models with one name: refused, so the wrong one never loads.
  const twin = await call('/v1/chat/completions', { body: { model: 'Twin', messages: [] } });
  assert.strictEqual(twin.status, 409);
  assert.strictEqual(loads.length, 0);
  // A full path works only when it is exactly one of the user's model files.
  await call('/v1/chat/completions', { body: { model: MODELS[2].file, messages: [] } });
  assert.deepStrictEqual(loads.map((l) => l[1]), ['Twin-A.gguf']);
});

test('load on request: alongside a model the user loaded, never replacing it; off loads nothing; refused without the key', async () => {
  await call('/v1/chat/completions', { body: { model: 'Tiny Chat', messages: [] } });
  assert.deepStrictEqual(loads, [['extra', 'Tiny-Chat-Q4_K_M.gguf']]);
  assert.strictEqual(world.main.model, 'Main Model');
  loads.length = 0;
  setServer({ loadOnRequest: false });
  world.extras = [];
  await call('/v1/chat/completions', { body: { model: 'Other Chat', messages: [] } });
  assert.strictEqual(loads.length, 0);
  setServer({ loadOnRequest: true });
  const r = await call('/v1/chat/completions', { body: { model: 'Other Chat', messages: [] }, key: '' });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(loads.length, 0);
});

test('load on request: unloaded after the idle minutes, never while busy; a model the user chose is kept', async () => {
  world.main = null;
  await call('/v1/chat/completions', { body: { model: 'Tiny Chat', messages: [] } });
  const req = serverModels.requested();
  assert.ok(req);
  serverModels.count(req.file, 1); // a request is running on it
  assert.strictEqual(await serverModels.check(Date.now() + 3 * 3600e3), false);
  serverModels.count(req.file, -1);
  assert.strictEqual(await serverModels.check(Date.now() + 29 * 60e3), false);
  assert.strictEqual(await serverModels.check(Date.now() + 31 * 60e3), true);
  assert.strictEqual(world.main, null);
  await call('/v1/chat/completions', { body: { model: 'Tiny Chat', messages: [] } });
  serverModels.userTook(MODELS[0].file);
  assert.strictEqual(serverModels.requested(), null);
  assert.strictEqual(await serverModels.check(Date.now() + 9 * 3600e3), false);
  assert.ok(world.main);
});

test('management: list, load, unload; downloads need the key and Internet access; no folder paths', async () => {
  const list = await call('/lmzh/v1/models', { method: 'GET' });
  assert.strictEqual(list.status, 200);
  assert.deepStrictEqual(list.json.data.map((m) => m.file), MODELS.map((m) => path.basename(m.file)));
  assert.ok(!list.text.includes(tmp.replace(/\\/g, '\\\\')), 'no full paths');
  assert.strictEqual(list.json.data.find((m) => m.id === 'Embed Small').kind, 'embeddings');
  const ld = await call('/lmzh/v1/models/load', { body: { model: 'Other Chat', alongside: true } });
  assert.strictEqual(ld.status, 200);
  assert.strictEqual(ld.json.loaded, 'extra');
  assert.strictEqual(serverModels.requested(), null); // loaded on purpose: not unloaded for being idle
  assert.strictEqual((await call('/lmzh/v1/models/load', { body: { model: 'C:\\x.gguf' } })).status, 404);
  const un = await call('/lmzh/v1/models/unload', { body: { model: 'Other Chat' } });
  assert.deepStrictEqual(un.json.unloaded, ['Other Chat']);
  const all = await call('/lmzh/v1/models/unload', { body: {} });
  assert.deepStrictEqual(all.json.unloaded, ['Main Model']);
  assert.strictEqual(world.main, null);
  // Downloads: only when the user allows it, always with the key, then Internet access, then the license.
  const notAllowed = await call('/lmzh/v1/downloads', { body: { repo: 'a/b', version: 'b-Q4_K_M' } });
  assert.strictEqual(notAllowed.status, 403);
  assert.match(notAllowed.json.error.message, /may not download/);
  setServer({ requireKey: false, allowDownloads: true });
  // Loading and unloading by name need the key even with "Require the key" off.
  assert.strictEqual((await call('/lmzh/v1/models/load', { body: { model: 'Tiny Chat' }, key: '' })).status, 401);
  assert.strictEqual((await call('/lmzh/v1/models/unload', { body: {}, key: '' })).status, 401);
  const noKey = await call('/lmzh/v1/downloads', { body: { repo: 'a/b', version: 'b-Q4_K_M' }, key: '' });
  assert.strictEqual(noKey.status, 401);
  const offline = await call('/lmzh/v1/downloads', { body: { repo: 'a/b', version: 'b-Q4_K_M' } });
  assert.strictEqual(offline.status, 403);
  assert.strictEqual(discoverCalls.length, 0, 'nothing asked of Hugging Face while Internet access is off');
  const jobs = await call('/lmzh/v1/downloads', { method: 'GET', key: '' });
  assert.strictEqual(jobs.json.data[0].version, 'b-Q4');
  assert.ok(!jobs.text.includes('secret'), 'no folder paths in download status');
  assert.strictEqual(jobs.json.data[0].error, 'Already in …');
  assert.strictEqual((await call('/lmzh/v1/downloads/7', { method: 'GET' })).json.id, 7);
  assert.strictEqual((await call('/lmzh/v1/downloads/99', { method: 'GET' })).status, 404);
  assert.strictEqual((await call('/lmzh/v1/other', { method: 'GET' })).status, 404);
});

test('management: a download with Internet access on (fake): version and license asked first', async () => {
  settings.update({ modelFolders: [path.join(tmp, 'models')] });
  setServer({ allowDownloads: true });
  settings.setInternetAccess(true);
  try {
    const bad = await call('/lmzh/v1/downloads', { body: { repo: '../etc' } });
    assert.strictEqual(bad.status, 400);
    const noVersion = await call('/lmzh/v1/downloads', { body: { repo: 'a/b' } });
    assert.match(noVersion.json.error.message, /b-Q4_K_M/);
    const noLicense = await call('/lmzh/v1/downloads', { body: { repo: 'a/b', file: 'b-Q4_K_M.gguf' } });
    assert.match(noLicense.json.error.message, /apache-2.0/);
    assert.strictEqual((await call('/lmzh/v1/downloads', { body: { repo: 'a/b', version: 'b-Q4_K_M', accept_license: true, folder: 'C:\\Windows' } })).status, 400);
    const ok = await call('/lmzh/v1/downloads', { body: { repo: 'a/b', version: 'b-Q4_K_M', accept_license: true } });
    assert.strictEqual(ok.status, 200);
    assert.strictEqual(ok.json.version, 'b-Q4_K_M');
    assert.strictEqual(ok.json.folder, undefined);
    assert.deepStrictEqual(discoverCalls.at(-1), ['download', 'a/b', 'b-Q4_K_M', settings.get().modelFolders[0]]);
  } finally { settings.setInternetAccess(false); }
});

test('pick one option: a JSON-schema enum, the answer checked against the options', async () => {
  const r = await call('/lmzh/v1/choose', { body: { question: 'Which?', options: ['red', 'green', 'blue'] } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(r.json, { choice: 'green', index: 1, model: 'Main Model' });
  const sent = seen.at(-1).body;
  assert.deepStrictEqual(sent.response_format.json_schema.schema.properties.choice.enum, ['red', 'green', 'blue']);
  assert.strictEqual(sent.chat_template_kwargs.enable_thinking, false);
  chooseAnswer = '{"choice":"purple"}';
  assert.strictEqual((await call('/lmzh/v1/choose', { body: { question: 'Which?', options: ['red', 'green'] } })).status, 502);
  for (const options of [['one'], ['a', 'a'], 'a,b', ['', 'b'], Array(51).fill(0).map((_, i) => `o${i}`)]) {
    assert.strictEqual((await call('/lmzh/v1/choose', { body: { question: 'q', options } })).status, 400, JSON.stringify(options).slice(0, 40));
  }
});

test('security review fixes: "pick one option" refuses remote pictures; errors never carry folder paths', async () => {
  const r = await call('/lmzh/v1/choose', { body: { options: ['a', 'b'], messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/x.png' } }] }] } });
  assert.strictEqual(r.status, 400);
  assert.strictEqual(seen.length, 0);
  const { noPaths } = apiServer._test;
  assert.strictEqual(noPaths('Model file not found: C:\\Users\\sam\\models\\a.gguf'), 'Model file not found: ….gguf');
  assert.strictEqual(noPaths("loading 'D:\\My Models\\Sam Lee\\q.gguf' now"), "loading '….gguf' now");
  assert.strictEqual(noPaths('at C:/Users/Sam Lee/x.bin'), 'at …');
  assert.strictEqual(noPaths(`in ${os.homedir()}\\a b\\c`).includes(os.homedir()), false);
  settings.update({ modelFolders: [path.join(tmp, 'My Models')] });
  assert.strictEqual(noPaths(`file ${path.join(tmp, 'My Models', 'x y.gguf')} gone`).includes('My Models'), false);
  assert.strictEqual(noPaths('in \\\\server\\share\\m.gguf now'), 'in … now');
  assert.strictEqual(noPaths('at /home/sam/m.gguf'), 'at …');
  assert.strictEqual(noPaths('Model file not found: /tmp/lmzh-x/models/a.gguf'), 'Model file not found: …');
  assert.strictEqual(noPaths("loading '/opt/models/q.gguf' now"), "loading '…' now");
  assert.strictEqual(noPaths('Use POST /v1/chat/completions'), 'Use POST /v1/chat/completions', 'API addresses stay');
  // A failed load on request: the engine's message reaches the program without the path.
  world.main = null;
  const saved = engine.load;
  engine.load = async (_l, args) => ({ status: 'error', model: args.name, file: args.file, error: `Model file not found: ${args.file}` });
  try {
    const f = await call('/v1/chat/completions', { body: { model: 'Tiny Chat', messages: [] } });
    assert.strictEqual(f.status, 503);
    assert.ok(!f.text.includes(tmp.slice(3, 20)), f.text);
  } finally { engine.load = saved; }
});

test('security review fixes: browser-marked requests refused; a tool_use wrapper cannot hide a picture; too-big bodies refused unread', async () => {
  assert.strictEqual((await call('/v1/models', { method: 'GET', headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.strictEqual((await call('/v1/models', { method: 'GET', headers: { 'Sec-Fetch-Site': 'same-site' } })).status, 403);
  assert.strictEqual((await call('/v1/models', { method: 'GET', headers: { 'Sec-Fetch-Site': 'none' } })).status, 200);
  const { remoteMedia } = apiServer._test;
  assert.ok(remoteMedia({ messages: [{ role: 'user', content: [{ type: 'tool_use', input: {}, content: [{ type: 'image_url', image_url: { url: 'http://example.com/x' } }] }] }] }));
  assert.ok(!remoteMedia({ messages: [{ role: 'assistant', content: [{ type: 'tool_use', input: { url: 'http://example.com/x' } }] }] }));
  // The tool-call exemption holds only for a chat message's content block, never for the whole request.
  assert.ok(remoteMedia({ type: 'tool_use', input: [{ role: 'user', content: [{ type: 'input_image', image_url: 'http://example.com/x' }] }] }));
  assert.ok(remoteMedia({ input: [{ type: 'tool_use', input: [{ type: 'input_image', image_url: 'http://example.com/x' }] }] }));
  assert.ok(remoteMedia({ messages: [{ type: 'tool_use', role: 'user', input: { url: 'http://example.com/x' } }] }));
  // With "Require the key" off: loading by name and remembered conversations still need the key.
  setServer({ requireKey: false, memory: true });
  world.main = st('Main Model', path.join(tmp, 'models', 'Main.gguf'));
  loads.length = 0;
  await call('/v1/chat/completions', { body: { model: 'Tiny Chat', messages: [] }, key: '' });
  assert.strictEqual(loads.length, 0);
  assert.strictEqual((await call('/v1/chat/completions', { body: { conversation: 'default', messages: [] }, key: '' })).status, 401);
  assert.strictEqual((await call('/v1/responses', { body: { previous_response_id: 'resp_1', input: 'x' }, key: '' })).status, 401);
  await call('/v1/chat/completions', { body: { model: 'Tiny Chat', messages: [] } }); // with the key it loads
  assert.deepStrictEqual(loads, [['extra', 'Tiny-Chat-Q4_K_M.gguf']]);
  const big = await new Promise((resolve) => {
    const r = http.request(`${base}/lmzh/v1/choose`, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Content-Length': 200 * 1024 * 1024 } }, (res) => { res.resume(); resolve(res.statusCode); });
    r.on('error', () => resolve(0));
    r.end();
  });
  assert.strictEqual(big, 413);
  assert.strictEqual((await call('/lmzh/v1/models/load', { body: { model: 'x', pad: 'y'.repeat(70 * 1024) } })).status, 413);
});

test('the engine log reader: only engine log files, from an offset, a new log read from its start', () => {
  const dir = path.join(tmp, 'logs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'engine.log'), 'line one\nline two\n');
  fs.writeFileSync(path.join(dir, 'engine-extra-2.log'), 'x\n');
  fs.writeFileSync(path.join(dir, 'settings.json'), '{"key":"secret"}');
  assert.deepStrictEqual(engineLog.files(dir).map((f) => f.name), ['engine.log', 'engine-extra-2.log']);
  const first = engineLog.read(dir, 'engine.log', -1);
  assert.strictEqual(first.text, 'line one\nline two\n');
  fs.appendFileSync(path.join(dir, 'engine.log'), 'line three\n');
  assert.strictEqual(engineLog.read(dir, 'engine.log', first.size).text, 'line three\n');
  fs.writeFileSync(path.join(dir, 'engine.log'), 'new\n'); // the engine started again
  assert.deepStrictEqual(engineLog.read(dir, 'engine.log', 500), { text: 'new\n', size: 4, reset: true });
  for (const bad of ['settings.json', '../engine.log', 'engine.log/../settings.json', 'ENGINE.LOG.txt', '']) assert.throws(() => engineLog.read(dir, bad, 0), bad);
});

test('Edit as JSON: the .mcp.json format checked, with plain reasons', () => {
  const ok = mcpJson.check(JSON.stringify({ mcpServers: { Notes: { command: 'npx', args: ['-y', 'notes'] }, Off: { command: 'C:\\Tools\\s.exe', disabled: true } } }));
  assert.ok(ok.ok, ok.errors.join(' '));
  assert.deepStrictEqual(ok.servers, [{ name: 'Notes', command: 'npx', args: ['-y', 'notes'], enabled: true }, { name: 'Off', command: 'C:\\Tools\\s.exe', args: [], enabled: false }]);
  assert.deepStrictEqual(mcpJson.check(mcpJson.format(ok.servers)).servers, ok.servers); // the same text back
  const bad = (v) => { const r = mcpJson.check(typeof v === 'string' ? v : JSON.stringify(v)); assert.strictEqual(r.ok, false); return r.errors.join(' '); };
  assert.match(bad('{ "mcpServers": { "a": { "command": "npx", } } }'), /not valid JSON/);
  assert.match(bad({ servers: {} }), /mcpServers/);
  assert.match(bad({ mcpServers: { a: { url: 'https://example.com/mcp' } } }), /web \(URL\)/);
  assert.match(bad({ mcpServers: { a: { command: 'npx', env: { NODE_OPTIONS: '--require x' } } } }), /env/);
  assert.match(bad({ mcpServers: { a: { command: 'npx', args: '-y notes' } } }), /list of texts/);
  assert.match(bad({ mcpServers: { a: { command: 'npx -y notes' } } }), /only the program/);
  assert.match(bad({ mcpServers: { a: { command: 'x\ny' } } }), /one short line/);
  assert.match(bad({ mcpServers: { 'My notes': { command: 'a' }, 'my_notes': { command: 'b' } } }), /too alike/);
  assert.match(bad({ mcpServers: { a: { command: 'a', cwd: 'C:\\' } } }), /cwd/);
  assert.match(bad({ mcpServers: { a: { command: 'a', args: ['ok', 'x\ny'] } } }), /hidden control/);
  assert.match(bad({ mcpServers: { a: { command: 'a', args: ['safe\u202Eexe.txt'] } } }), /hidden control/);
  assert.match(bad({ mcpServers: { a: { command: 'a', shell: true } } }), /not read here/);
  assert.match(bad('x'.repeat(300 * 1024)), /too long/);
});

test('the in-app examples: the address, never the real key; log levels', async () => {
  const docs = await src('server/apiDocs.ts');
  for (const x of docs.EXAMPLES) {
    for (const l of docs.LANGS) {
      const code = docs.example(x.id, l.id, 'http://127.0.0.1:7020', 'Tiny Chat', true);
      assert.match(code, /127\.0\.0\.1:7020/);
      assert.match(code, /LMZH_KEY/);
      assert.doesNotMatch(code, /lmzh-[0-9a-f]{8}/);
      if (l.id === 'python') assert.doesNotMatch(code, /\btrue\b|\bfalse\b/);
      const plain = docs.example(x.id, l.id, 'http://127.0.0.1:7020', 'Tiny Chat', false);
      assert.doesNotMatch(plain, /LMZH_KEY|Authorization/);
    }
  }
  assert.strictEqual(docs.lineLevel('0.01.002.123 E failed to load model'), 'error');
  assert.strictEqual(docs.lineLevel('0.01.002.123 W something'), 'warn');
  assert.strictEqual(docs.lineLevel('0.01.002.123 D detail'), 'debug');
  assert.strictEqual(docs.lineLevel('main: server is listening'), 'info');
  assert.strictEqual(docs.showLine('0.0 D x', 'info'), false);
  assert.strictEqual(docs.showLine('0.0 W x', 'error'), false);
  assert.strictEqual(docs.showLine('0.0 W x', 'warn'), true);
});

test('keep running when the window is closed: only with the tray, the server on and the setting on', () => {
  const { keepAliveWhen } = require('../electron/desktop.cjs');
  assert.strictEqual(keepAliveWhen({ hasTray: true, quitting: false, running: true, keepRunning: true }), true);
  for (const off of [{ hasTray: false }, { quitting: true }, { running: false }, { keepRunning: false }]) {
    assert.strictEqual(keepAliveWhen({ hasTray: true, quitting: false, running: true, keepRunning: true, ...off }), false, JSON.stringify(off));
  }
});

test('an embedding model starts with the engine\'s embeddings switch and a batch that holds a whole text', () => {
  assert.deepStrictEqual(engine.embeddingArgs(2048), ['--embeddings', '--batch-size', '2048', '--ubatch-size', '2048']);
  assert.deepStrictEqual(engine.embeddingArgs(131072).slice(2), ['8192', '--ubatch-size', '8192']);
  assert.strictEqual(engine.embeddingArgs(0)[2], '2048');
});

test('settings: server options are checked and saved', async () => {
  await assert.rejects(apiServer.configure({ requestIdleMin: 7 }), /listed times/);
  const s = await apiServer.configure({ requestIdleMin: 60, keepRunning: true, separateThinking: false });
  assert.strictEqual(s.requestIdleMin, 60);
  assert.strictEqual(s.keepRunning, true);
  assert.strictEqual(settings.get().server.separateThinking, false);
  await apiServer.configure({ requestIdleMin: 30, keepRunning: false, separateThinking: true });
});
