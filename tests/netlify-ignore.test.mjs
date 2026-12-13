// netlify.toml: a push that changes nothing in site/ is not published (the free plan's ~20 publishes a month ran out on
// 2 December 2026 and the site stayed old for 11 days). The rule is run here the way Netlify runs it, in a real git
// repository: it must skip only when it is sure nothing in site/ changed, and publish in every other case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const toml = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
const rule = (toml.match(/^\s*ignore\s*=\s*'([^']*)'\s*$/m) || [])[1];

test('netlify.toml still publishes site/ with no build step', () => {
  assert.match(toml, /^\s*publish\s*=\s*"site"\s*$/m);
  assert.match(toml, /^\s*command\s*=\s*""\s*$/m);
});

test('the ignore rule skips a push without site changes and publishes everything else', () => {
  assert.ok(rule, 'netlify.toml has an ignore rule');
  const dir = mkdtempSync(join(tmpdir(), 'casa-netlify-'));
  try {
    const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }) }).trim();
    const put = (p, s) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), s); };
    const commit = m => { git('add', '-A'); git('commit', '-q', '-m', m); return git('rev-parse', 'HEAD'); };
    git('init', '-q');
    put('site/index.html', 'v1'); put('worker/worker.js', 'w1'); put('netlify.toml', 'a');
    const c1 = commit('one');
    put('worker/worker.js', 'w2'); put('PROGRESS.md', 'notes');
    const c2 = commit('worker and notes only');
    put('site/chat.js', 'new');
    const c3 = commit('a site change');
    put('netlify.toml', 'b');
    const c4 = commit('netlify.toml change');
    const run = (cached, ref) => spawnSync('sh', ['-c', rule], { cwd: dir, env: Object.assign({}, process.env, { CACHED_COMMIT_REF: cached, COMMIT_REF: ref }) }).status;
    assert.equal(run(c1, c2), 0, 'only the Worker and the notes changed: skipped');
    assert.notEqual(run(c2, c3), 0, 'site/ changed: published');
    assert.notEqual(run(c1, c3), 0, 'site/ changed since the last publish, even with Worker commits between: published');
    assert.notEqual(run(c3, c4), 0, 'netlify.toml changed: published');
    assert.notEqual(run(c3, c3), 0, 'a publish asked for by hand (same commit): published');
    assert.notEqual(run('', c3), 0, 'no earlier publish to compare with: published');
    assert.notEqual(run('0123456789abcdef0123456789abcdef01234567', c3), 0, 'an earlier commit it cannot find: published');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
