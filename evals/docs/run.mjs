// A reading test for photographed documents, for the assistant the owner uses today (/ai/intake).
// There is no model key where this code is developed, so the model's seat is taken by whoever answers: another Claude
// model looks at the picture and at the exact request the Worker would send, and writes the answer the assistant would
// give. The real Worker code then turns that answer into cards, and each document's own check says pass or fail.
// It is NOT the live assistant; a failure here is a real gap in the instructions or in the code, a pass is weaker
// evidence than a run with the real model.
//
//   node evals/docs/render.mjs                                   the pictures (once)
//   node evals/docs/run.mjs --list
//   node evals/docs/run.mjs --request <id> [--dir <folder>]      writes the request the Worker would send, names the picture
//   node evals/docs/run.mjs --answer <id> <answer.json> [--who <name>] [--dir <folder>]
//        answer.json is the input of the file_record tool: { kind, reply, summary, done, confidence, fields, field_sources,
//        unresolved, extra_proposals? }. Prints the cards the owner would see and PASS or FAIL with the reasons.
//   node evals/docs/run.mjs --summary [--dir <folder>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCUMENTS, CONTEXT } from './documents.mjs';
import { fakeNet, call, intakeBody, toolReply } from '../../tests/helpers/worker.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const DIR = path.resolve(String(arg('dir') && arg('dir') !== true ? arg('dir') : path.join(HERE, 'out')));
const toolName = body => body && body.tools && body.tools[0] && body.tools[0].name;
const chat = toolReply({ kind: 'chat', reply: 'Noted.', summary: '', done: true, confidence: 1, fields: {}, field_sources: [], unresolved: [] });
// the sentence the chat screen sends with a photo, taken from the site itself so that it cannot drift
const said = (() => { const s = fs.readFileSync(path.join(HERE, '..', '..', 'site', 'chat.js'), 'utf8'); const m = s.match(/text: '(Here is a photo or PDF of a document\.[^']*)' \+ \(houseCtx \? '[^']*' : '([^']*)'\) \+ '\.'/); if (!m) throw new Error('the photo sentence was not found in site/chat.js'); return m[1] + m[2] + '.'; })();
const picture = id => path.join(HERE, 'img', id + '.jpg');
const doc = id => { const d = DOCUMENTS.find(x => x.id === id); if (!d) { console.log('No such document: ' + id + '. Use --list.'); process.exit(1); } return d; };
const body = d => intakeBody('', { image: { mime: 'image/jpeg', data: fs.readFileSync(picture(d.id)).toString('base64') }, messages: [{ role: 'user', text: said }], context: JSON.parse(JSON.stringify(CONTEXT)) });

if (arg('list')) { for (const d of DOCUMENTS) console.log(d.id.padEnd(18) + d.title); process.exit(0); }

if (arg('request')) {
  const d = doc(String(arg('request')));
  if (!fs.existsSync(picture(d.id))) { console.log('The picture is missing. Run: node evals/docs/render.mjs'); process.exit(1); }
  const net = fakeNet({ model: () => chat });
  let sent;
  try { await call('/ai/intake', body(d)); sent = net.model().find(c => toolName(c.body) === 'file_record').body; } finally { net.restore(); }
  const out = path.join(DIR, d.id); fs.mkdirSync(out, { recursive: true });
  const system = typeof sent.system === 'string' ? sent.system : (sent.system || []).map(b => b.text || '').join('\n');
  fs.writeFileSync(path.join(out, 'system.txt'), system);
  fs.writeFileSync(path.join(out, 'tool.json'), JSON.stringify(sent.tools[0], null, 1));
  fs.writeFileSync(path.join(out, 'messages.json'), JSON.stringify(sent.messages.map(m => ({ role: m.role, content: m.content.map(b => b.type === 'image' ? { type: 'image', note: 'the picture: ' + picture(d.id) } : b) })), null, 1));
  console.log('DOCUMENT ' + d.id + '\npicture:  ' + picture(d.id) + '\nsystem:   ' + path.join(out, 'system.txt') + '\ntool:     ' + path.join(out, 'tool.json') + '   (the one tool the assistant must call, with its fields)\nmessages: ' + path.join(out, 'messages.json') +
    '\nAnswer with: node evals/docs/run.mjs --answer ' + d.id + ' <answer.json> --who <name> --dir ' + DIR);
  process.exit(0);
}

if (arg('answer')) {
  const d = doc(String(arg('answer')));
  const i = process.argv.indexOf('--answer'); const file = process.argv[i + 2];
  if (!file || file.startsWith('--')) { console.log('Give the answer file: --answer <id> <answer.json>'); process.exit(1); }
  const answer = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!answer || typeof answer.kind !== 'string') { console.log('NOT ACCEPTED: the answer is the input of file_record and needs at least "kind".'); process.exit(1); }
  const net = fakeNet({ model: b => toolName(b) === 'file_record' ? toolReply(answer) : chat });
  let r;
  try { r = await call('/ai/intake', body(d)); } finally { net.restore(); }
  if (r.status !== 200) { console.log('The Worker refused the request: ' + r.status + ' ' + JSON.stringify(r.json)); process.exit(1); }
  const cards = (r.json.proposals || [r.json.proposal]).map(p => ({ kind: p.kind, done: p.done, fields: p.fields || {}, question: p.question ? p.question.text : null, reply: p.reply || '', unresolved: p.unresolved || [] }));
  const records = cards.filter(c => !['answer', 'chat', 'unclear'].includes(c.kind));
  const problems = d.expect(records);
  const who = String(arg('who') && arg('who') !== true ? arg('who') : 'someone');
  const result = { id: d.id, title: d.title, who, pass: problems.length === 0, problems, cards, answer };
  fs.mkdirSync(DIR, { recursive: true });
  const all = path.join(DIR, 'results-' + who + '.json'); const prev = fs.existsSync(all) ? JSON.parse(fs.readFileSync(all, 'utf8')) : [];
  fs.writeFileSync(all, JSON.stringify(prev.filter(x => x.id !== d.id).concat([result]), null, 1));
  console.log((result.pass ? 'PASS  ' : 'FAIL  ') + d.id + ': ' + d.title);
  for (const p of problems) console.log('  - ' + p);
  console.log('What the owner would see:');
  for (const c of cards) console.log('  [' + c.kind + (c.done === false ? ', not complete' : '') + '] ' + JSON.stringify(c.fields) + (c.question ? '  QUESTION: ' + c.question : '') + (c.reply ? '  SAYS: ' + c.reply : ''));
  process.exit(0);
}

if (arg('summary')) {
  const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter(f => /^results-.*\.json$/.test(f)) : [];
  for (const f of files) { const rs = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); console.log(f + ': ' + rs.filter(x => x.pass).length + ' of ' + rs.length + ' passed'); for (const x of rs.filter(y => !y.pass)) console.log('  FAIL ' + x.id + ': ' + x.problems.join(' | ')); }
  if (!files.length) console.log('No results in ' + DIR);
  process.exit(0);
}
console.log('Use --list, --request <id>, --answer <id> <answer.json> or --summary.');
