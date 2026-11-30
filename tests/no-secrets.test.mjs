// Rule 10: no secret keys in any file. Since 30 November 2026 the GitHub repository is PUBLIC (Netlify's free plan
// publishes a private repository only for the owner's own commits), so a key committed by mistake is a key given away.
// This test reads every tracked file and fails on anything that looks like a secret.
// The Supabase address and its "publishable" key in site/config.js are meant to be public: every browser gets them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(f => f && f !== 'package-lock.json' && !/\.(png|jpe?g|ico|svg|pdf)$/i.test(f));

const SECRETS = [
  ['an Anthropic API key', /sk-ant-[A-Za-z0-9_-]{16,}/],
  ['a Google API key', /AIza[0-9A-Za-z_-]{30,}/],
  ['a Supabase secret key', /sb_secret_[A-Za-z0-9_-]{8,}/],
  ['a Supabase access token', /sbp_[a-f0-9]{24,}/],
  ['a GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['a Cloudflare or Netlify token', /(?:CLOUDFLARE_API_TOKEN|NETLIFY_AUTH_TOKEN)\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}/],
  ['a private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a Slack token', /xox[bap]-[A-Za-z0-9-]{12,}/]
];
// a signed token (three base64 parts): only the public "anon" role may ever appear
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g;
const roleOf = t => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString('utf8')).role || '(none)'; } catch (e) { return '(unreadable)'; } };

test('no tracked file holds a secret key', () => {
  assert.ok(files.length > 50, 'the file list is empty: is this a git checkout?');
  const found = [];
  for (const f of files) {
    if (f === 'tests/no-secrets.test.mjs') continue;
    let text; try { text = readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { continue; }
    for (const [what, re] of SECRETS) if (re.test(text)) found.push(f + ': looks like ' + what);
    for (const t of text.match(JWT) || []) { const r = roleOf(t); if (r !== 'anon') found.push(f + ': a signed token with role ' + r); }
  }
  assert.deepEqual(found, []);
});

test('the one config file holds only what every browser is given anyway', () => {
  const cfg = readFileSync(path.join(ROOT, 'site', 'config.js'), 'utf8');
  const key = (cfg.match(/SUPABASE_ANON_KEY:\s*'([^']+)'/) || [])[1] || '';
  assert.ok(/^sb_publishable_/.test(key) || roleOf(key) === 'anon', 'site/config.js must hold the publishable (anon) key, never a secret or service key');
  assert.doesNotMatch(cfg, /ANTHROPIC|GEMINI|SERVICE_ROLE|sb_secret_/i, 'model keys live in the Worker\'s Variables and Secrets, never here');
});
