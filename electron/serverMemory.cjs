// "Remember conversations" for the Local server (off by default): a program sends only its newest
// message plus a conversation id, and LMZH adds the earlier messages itself.
//   /v1/chat/completions: "conversation": "<any id the program picks>".
//   /v1/responses: "conversation": "<id>", or "previous_response_id": "<the id of an earlier answer>".
// Privacy: kept in memory only, never written to disk; forgotten when the server stops, when the
// setting is turned off, with "Forget all", and when LMZH closes. At most 100 conversations (the
// least recently used is forgotten first), each up to 400 messages and about 4 MB.
const MAX_CONVERSATIONS = 100;
const MAX_ITEMS = 400;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL = 64 * 1024 * 1024;
const ID = /^[\w.:-]{1,128}$/;

const store = new Map(); // key -> { items, bytes } (Map order: least recently used first)

const validId = (id) => typeof id === 'string' && ID.test(id);

function get(key) {
  const e = store.get(key);
  if (!e) return null;
  store.delete(key); store.set(key, e); // most recently used now
  return e.items;
}

/** Keeps `items` under `key`: the oldest items go first when it is too long or too big. */
function put(key, items) {
  let list = items.slice(-MAX_ITEMS);
  let bytes = Buffer.byteLength(JSON.stringify(list));
  while (bytes > MAX_BYTES && list.length > 1) { list = list.slice(Math.ceil(list.length / 4)); bytes = Buffer.byteLength(JSON.stringify(list)); }
  if (bytes > MAX_BYTES) return false; // a single giant message: not kept
  store.delete(key);
  store.set(key, { items: list, bytes });
  // Also at most 64 MB in all (each answer of a chain keeps its own copy of the conversation).
  const total = () => [...store.values()].reduce((a, e) => a + e.bytes, 0);
  while (store.size > MAX_CONVERSATIONS || (store.size > 1 && total() > MAX_TOTAL)) store.delete(store.keys().next().value);
  return true;
}

function clear() { const n = store.size; store.clear(); return n; }

// ---- Chat completions ----

/** The messages to send for a chat request with conversation `id`: the earlier ones, then the new ones. */
function chatMessages(id, messages) { return [...(get(`chat:${id}`) || []), ...messages]; }

/** After a reply: the new messages and the answer join the conversation. */
function chatSave(id, messages, answer) {
  const before = get(`chat:${id}`) || [];
  return put(`chat:${id}`, [...before, ...messages, answer]);
}

/**
 * The assistant's message from a chat reply: the JSON of a normal reply, or the pieces of a streamed
 * one (each `data:` line's delta). Thinking is not kept (it is not sent back to models).
 */
function chatAnswer(json) {
  const m = json?.choices?.[0]?.message;
  if (!m) return null;
  return { role: 'assistant', content: m.content ?? '', ...(Array.isArray(m.tool_calls) && m.tool_calls.length ? { tool_calls: m.tool_calls } : {}) };
}
function chatStreamCollector() {
  let content = '';
  const calls = [];
  let any = false;
  return {
    event(data) {
      const delta = data?.choices?.[0]?.delta;
      if (!delta) return;
      any = true;
      if (typeof delta.content === 'string') content += delta.content;
      for (const t of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
        const i = Number.isInteger(t.index) ? t.index : calls.length;
        const c = calls[i] || (calls[i] = { id: '', type: 'function', function: { name: '', arguments: '' } });
        if (t.id) c.id = t.id;
        if (t.function?.name) c.function.name += t.function.name;
        if (t.function?.arguments) c.function.arguments += t.function.arguments;
      }
    },
    answer() {
      if (!any) return null;
      const tc = calls.filter(Boolean);
      return { role: 'assistant', content, ...(tc.length ? { tool_calls: tc } : {}) };
    },
  };
}

// ---- Responses ----

/** A Responses request's input as a list of items ("hello" becomes one user message). */
function inputItems(input) {
  if (typeof input === 'string') return [{ role: 'user', content: input }];
  return Array.isArray(input) ? input : [];
}

/** Output items that can be sent back as input: messages and tool calls (not thinking). */
function keepOutput(output) {
  return (Array.isArray(output) ? output : []).filter((o) => o && ['message', 'function_call', 'function_call_output'].includes(o.type))
    .map((o) => (o.type === 'message' ? { type: 'message', role: o.role || 'assistant', content: (o.content || []).filter((c) => c && c.type === 'output_text').map((c) => ({ type: 'output_text', text: String(c.text || '') })) } : o));
}

/** The earlier items for a Responses request, or null when its previous_response_id is unknown. */
function responsesHistory(body) {
  if (body.previous_response_id !== undefined) return get(`resp:${body.previous_response_id}`);
  if (body.conversation !== undefined) return get(`conv:${body.conversation}`) || [];
  return [];
}

/** After an answer: the whole conversation is kept under the answer's id (and the conversation id). */
function responsesSave(body, history, response) {
  if (!response || typeof response.id !== 'string' || !validId(response.id)) return false;
  const items = [...history, ...inputItems(body.input), ...keepOutput(response.output)];
  put(`resp:${response.id}`, items);
  if (body.conversation !== undefined) put(`conv:${body.conversation}`, items);
  return true;
}

module.exports = {
  validId, chatMessages, chatSave, chatAnswer, chatStreamCollector, inputItems, keepOutput, responsesHistory, responsesSave, clear,
  count: () => store.size, MAX_CONVERSATIONS, MAX_ITEMS,
};
