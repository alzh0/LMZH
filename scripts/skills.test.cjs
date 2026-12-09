// Skills and tools: reading a SKILL.md's name and description, LMZH's own example skills, and
// splitting a tool server's arguments.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { frontMatter } = require('../electron/skills.cjs');
const { splitArgs } = require('../electron/mcp.cjs');

test('the name and description of a skill come from its first lines', () => {
  const fm = frontMatter('---\nname: meeting-notes\ndescription: "Summarize notes: decisions, actions"\nother: x\n---\n# Body');
  assert.strictEqual(fm.name, 'meeting-notes');
  assert.strictEqual(fm.description, 'Summarize notes: decisions, actions');
  assert.deepStrictEqual(frontMatter('# no front matter'), {});
  assert.strictEqual(frontMatter('\uFEFF---\r\nname: a\r\ndescription: b\r\n---\r\n').name, 'a');
});

test("LMZH's example skills are its own and complete", () => {
  const dir = path.join(__dirname, '..', 'skills');
  const names = fs.readdirSync(dir);
  assert.ok(names.length >= 3, names.join(','));
  for (const n of names) {
    const fm = frontMatter(fs.readFileSync(path.join(dir, n, 'SKILL.md'), 'utf8'));
    assert.strictEqual(fm.name, n, `${n}: the name matches its folder`);
    assert.ok(fm.description && fm.description.length > 40, `${n}: a useful description`);
  }
});

test("a tool server's arguments split as on Windows' command line", () => {
  assert.deepStrictEqual(splitArgs('-y some-server "C:\\My notes" --flag'), ['-y', 'some-server', 'C:\\My notes', '--flag']);
  assert.deepStrictEqual(splitArgs(''), []);
});

test('skills and tools rating: the chat template and the size decide', () => {
  const { rate, paramsFromLabel } = require('../electron/toolfit.cjs');
  assert.deepStrictEqual(paramsFromLabel('30B-A3B'), { total: 30, active: 3 });
  assert.strictEqual(paramsFromLabel('135M').total, 0.135);
  const tpl = '{% if tools %}<tool_call>{% endif %}';
  assert.strictEqual(rate(tpl, '27B', 0).level, 'good');
  assert.strictEqual(rate(tpl, '9B', 0).level, 'ok');
  assert.strictEqual(rate(tpl, '0.8B', 0).level, 'weak');
  assert.strictEqual(rate('{{ messages }}', '27B', 0).level, 'none');
  assert.strictEqual(rate(null, '27B', 0).level, 'unknown');
  assert.strictEqual(rate(tpl, '', 16e9).level, 'good'); // 16 GB file: about 27B at 4-bit
  assert.strictEqual(rate(tpl, '7B', 0, 'nomic-embed-text').level, 'none');
});
