// "Edit as JSON" for tool servers: the .mcp.json format ({ "mcpServers": { "<name>": { "command",
// "args", "disabled" } } }) read and checked before anything is saved. Only programs on this PC
// (stdio) are taken: web (URL) servers, "env" and "cwd" are refused with a plain reason, so a pasted
// file never does something LMZH would not show in its own form.
const MAX_TEXT = 256 * 1024;
const MAX_SERVERS = 50;
const KEYS = new Set(['command', 'args', 'disabled', 'type']);

/** "line 3, column 7" for a JSON parse error, when the message gives the position. */
function where(text, message) {
  const m = String(message).match(/position (\d+)/);
  if (!m) return '';
  const before = text.slice(0, Number(m[1]));
  const line = before.split('\n').length;
  return ` (line ${line}, column ${Number(m[1]) - before.lastIndexOf('\n')})`;
}

const nameKey = (x) => x.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 20).toLowerCase();

/**
 * Checks the text. Returns { ok, errors: [plain sentences], servers: [{ name, command, args, enabled }] }.
 */
function check(text) {
  const errors = [];
  const servers = [];
  const t = String(text ?? '');
  if (t.length > MAX_TEXT) return { ok: false, errors: ['The text is too long (256 KB at most).'], servers };
  let v;
  try { v = JSON.parse(t); } catch (e) {
    return { ok: false, errors: [`This is not valid JSON${where(t, e.message)}. Check the commas, quotes and brackets.`], servers };
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false, errors: ['The text must be one JSON object: { "mcpServers": { … } }.'], servers };
  if (v.servers !== undefined && v.mcpServers === undefined) return { ok: false, errors: ['Use "mcpServers" (the .mcp.json name) instead of "servers".'], servers };
  for (const k of Object.keys(v)) if (k !== 'mcpServers') errors.push(`"${k.slice(0, 40)}" is not read here: only "mcpServers" is.`);
  const all = v.mcpServers;
  if (!all || typeof all !== 'object' || Array.isArray(all)) return { ok: false, errors: [...errors, '"mcpServers" must be an object: { "Name": { "command": "npx", "args": ["-y", "…"] } }.'], servers };
  const names = Object.keys(all);
  if (names.length > MAX_SERVERS) errors.push(`At most ${MAX_SERVERS} tool servers.`);
  const seen = new Map();
  for (const raw of names.slice(0, MAX_SERVERS)) {
    const name = raw.trim();
    const at = `"${name.slice(0, 40)}"`;
    if (!name || name.length > 40) { errors.push(`Each name must be 1 to 40 characters (${at}).`); continue; }
    if (/[\u0000-\u001f\u007f]/.test(name)) { errors.push(`${at}: names cannot contain control characters.`); continue; }
    if (seen.has(nameKey(name))) { errors.push(`${at} and "${seen.get(nameKey(name))}" are too alike: give them different names.`); continue; }
    seen.set(nameKey(name), name);
    const s = all[raw];
    if (!s || typeof s !== 'object' || Array.isArray(s)) { errors.push(`${at} must be an object with a "command".`); continue; }
    if (s.url !== undefined || s.httpUrl !== undefined || s.serverUrl !== undefined || (s.type !== undefined && s.type !== 'stdio')) {
      errors.push(`${at}: web (URL) tool servers are not supported. LMZH runs tool servers as programs on this PC.`); continue;
    }
    if (s.env !== undefined) { errors.push(`${at}: "env" is not supported yet. Put what it needs in "args".`); continue; }
    if (s.cwd !== undefined) { errors.push(`${at}: "cwd" is not supported. Give full paths in "args".`); continue; }
    const extra = Object.keys(s).filter((k) => !KEYS.has(k));
    if (extra.length) { errors.push(`${at}: ${extra.slice(0, 3).map((k) => `"${k.slice(0, 30)}"`).join(', ')} ${extra.length > 1 ? 'are' : 'is'} not read here.`); continue; }
    let command = typeof s.command === 'string' ? s.command.trim() : '';
    if (/^"[^"]*"$/.test(command)) command = command.slice(1, -1).trim();
    if (!command) { errors.push(`${at} needs a "command", for example "npx".`); continue; }
    if (command.length > 1000 || /[\r\n]/.test(command)) { errors.push(`${at}: the command must be one short line.`); continue; }
    let programOnly = true;
    try { programOnly = !require('./runtimes.cjs').argsInProgram(command); } catch { /* checked again when it is added */ }
    if (!programOnly) { errors.push(`${at}: put only the program in "command" (for example "npx") and the rest in "args".`); continue; }
    if (s.args !== undefined && (!Array.isArray(s.args) || s.args.some((a) => typeof a !== 'string'))) {
      errors.push(`${at}: "args" must be a list of texts, for example ["-y", "some-server"].`); continue;
    }
    const args = s.args || [];
    if (args.length > 100 || args.some((a) => a.length > 4000)) { errors.push(`${at}: too many or too long arguments.`); continue; }
    // Line breaks and direction marks could hide part of the start line from the scanner and from you.
    if (args.some((a) => /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(a))) { errors.push(`${at}: the arguments cannot contain line breaks or hidden control characters.`); continue; }
    if (s.disabled !== undefined && typeof s.disabled !== 'boolean') { errors.push(`${at}: "disabled" must be true or false.`); continue; }
    servers.push({ name, command, args, enabled: s.disabled !== true });
  }
  return { ok: errors.length === 0, errors, servers };
}

/** The tool servers as .mcp.json text. */
function format(servers) {
  const out = {};
  for (const s of servers) out[s.name] = { command: s.command, args: s.args || [], ...(s.enabled === false ? { disabled: true } : {}) };
  return `${JSON.stringify({ mcpServers: out }, null, 2)}\n`;
}

module.exports = { check, format };
