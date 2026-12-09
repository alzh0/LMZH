// Auto model switch: which messages count as hard.
const test = require('node:test');
const assert = require('node:assert');
const { classify } = require('../electron/autoswitch.cjs');

test('short, simple messages go to the quick model', () => {
  for (const t of ['hi', 'Hello! How are you?', 'What is the capital of France?', 'thanks', 'Tell me a joke', 'Meet on 2025-03-14?', 'Party on 12/25?', 'I like tea; she likes coffee;',
    'Can you let me know the capital of Spain?', "Let's go!", 'What is the function of the liver?', 'What time does my yoga class start?',
    'Is today a public holiday?', 'How can I improve my sleep?', 'Can I preview it?', 'Is this jacket waterproof?', 'Will it resolve itself?',
    'Using Chrome', 'From Paris', 'from home', 'Is the public holiday (Monday) a day off?', 'my class tomorrow: pens or pencils?']) {
    assert.strictEqual(classify(t).kind, 'quick', t);
  }
});

test('code, maths, files, long text and "explain / debug" asks go to the strong model', () => {
  assert.strictEqual(classify('fix this:\n```js\nconst a = 1\n```').kind, 'strong');
  assert.strictEqual(classify('def add(a, b): return a + b').kind, 'strong');
  assert.strictEqual(classify('what is 37 * 41').kind, 'strong');
  assert.strictEqual(classify('what is 3/4 + 1/8').kind, 'strong');
  assert.strictEqual(classify('console.log(x);').kind, 'strong');
  for (const t of ['const total = items.length', 'import numpy as np', 'function greet(name) {', 'SELECT name FROM users', 'std::vector<int> v', 'print(x)']) {
    assert.strictEqual(classify(t).kind, 'strong', t);
  }
  assert.strictEqual(classify('Can you prove that sqrt 2 is irrational?').kind, 'strong');
  assert.strictEqual(classify('Please review my essay').kind, 'strong');
  assert.strictEqual(classify('read this', 1).kind, 'strong');
  assert.strictEqual(classify('word '.repeat(100)).kind, 'strong');
  assert.strictEqual(classify('Explain why the sky is blue, step by step').kind, 'strong');
  assert.strictEqual(classify('Can you debug my login page?').kind, 'strong');
  assert.ok(classify('Compare two laptops').reason.length > 0);
});
