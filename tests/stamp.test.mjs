// Fix 7 and rule 10: the version stamp may only touch "?v<token>" on asset references, and no stray stamp may exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stampText, strayStamps, siteFiles, currentToken } from '../tools/stamp.mjs';
import { read } from './helpers/site.mjs';

test('the stamp changes asset references and nothing else', () => {
  const src = [
    "import { html } from './h.js?vmud6uo9u';",
    '<link rel="stylesheet" href="./styles.css?vmud6uo9u" />',
    "url = 'https://mail.google.com/mail/?view=cm&fs=1&to=';",
    "reply.replace(/\\b(I'?ve|I have) saved/i, 'x');",
    "fetch('/api?version=2&v=3');"
  ].join('\n');
  const out = stampText(src, 'abc123xyz');
  assert.match(out, /h\.js\?vabc123xyz'/);
  assert.match(out, /styles\.css\?vabc123xyz"/);
  assert.match(out, /\?view=cm&fs=1/);
  assert.match(out, /I'\?ve\|I have/);
  assert.match(out, /\?version=2&v=3/);
  assert.throws(() => stampText(src, 'NOT OK'));
});

test('no line in site/ carries a stray stamp (the corruption of fix 7)', () => {
  const tok = currentToken();
  assert.ok(tok, 'index.html carries a stamp');
  for (const f of siteFiles()) assert.deepEqual(strayStamps(readFileSync(f, 'utf8'), tok), [], f);
});

test('the Gmail compose link is intact', () => {
  assert.match(read('site/chat.js'), /https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&to=/);
});
