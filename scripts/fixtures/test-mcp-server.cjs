// A tiny MCP server for LMZH's tests: two tools (add_numbers and echo), spoken over standard input
// and output, one JSON-RPC message per line. Run by the tests with LMZH's own Node: never shipped.
const readline = require('node:readline');

const TOOLS = [
  { name: 'add_numbers', description: 'Adds two numbers and returns the sum.',
    inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] } },
  { name: 'echo', description: 'Returns the text it is given.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
];

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
process.stderr.write('test server started\n'); // a log line on stderr, as real servers do

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let m;
  try { m = JSON.parse(line); } catch { return; }
  if (m.method === 'initialize') {
    send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'lmzh-test', version: '1.0.0' } } });
  } else if (m.method === 'tools/list') {
    send({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
  } else if (m.method === 'tools/call') {
    const { name, arguments: a = {} } = m.params || {};
    if (name === 'add_numbers') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: String(Number(a.a) + Number(a.b)) }] } });
    else if (name === 'echo') send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: String(a.text ?? '') }] } });
    else send({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: `No tool ${name}` }], isError: true } });
  } else if (m.id !== undefined) {
    send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  }
});
