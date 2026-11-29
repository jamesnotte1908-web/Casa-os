// Today was grey and frozen on James's phone the first evening the app was live: the dark shade that belongs over the
// villa photo covered the whole screen and swallowed every tap. (Fix 27 in MASTER-PROMPT.md. It only happens when a
// villa HAS a photo, which is why it was never reproduced before.) tests/browser-smoke.mjs checks the same in Chromium.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const css = fs.readFileSync(new URL('../site/styles.css', import.meta.url), 'utf8');

test('the shade over the Today photo stays inside the photo, and can never swallow a tap', async () => {
  const win = new Window({ width: 390, height: 844 });
  win.document.head.innerHTML = '<style>' + css + '</style>';
  win.document.body.innerHTML = '<div class="shell"><div class="body"><main class="main"><section class="hero"><div class="hero-shade"></div><div class="hero-body">Good evening</div></section><section class="card">This month</section></main></div></div>';
  const style = sel => win.getComputedStyle(win.document.querySelector(sel));
  // An absolutely placed box fills its nearest positioned ancestor. That has to be the photo, not the screen.
  assert.equal(style('.hero-shade').position, 'absolute');
  assert.equal(style('.hero').position, 'relative', 'the photo is the box the shade is measured against');
  assert.equal(style('.hero').overflow, 'hidden', 'and it cuts off anything that sticks out');
  assert.equal(style('.hero-shade').pointerEvents, 'none', 'second lock: the shade never takes a tap');
  await win.happyDOM.close();
});
