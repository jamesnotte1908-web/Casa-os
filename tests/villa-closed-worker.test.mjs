// A closed villa (migration 008, James, 5 December 2026, decision 19) through the Worker's /ai/intake, the assistant in
// use on live: the site marks the closed villa in what it sends; the Worker passes the mark on, so the model's choice
// of that villa for a new stay becomes the question "it is closed, which villa?", and no card.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeNet, call, intakeBody, toolReply } from './helpers/worker.mjs';

const houses = [{ id: 'h1', name: 'Can Blau', short: 'Blau' }, { id: 'h2', name: 'Villa Sol', short: 'Sol' }, { id: 'h3', name: 'Sa Penya', short: 'Penya', closed: true }];
const sysText = b => (typeof b.system === 'string' ? b.system : (b.system || []).map(x => x.text || '').join('\n'));
const said = 'Book the Parkers into Sa Penya from 10 to 17 June 2027, 9000 direct';
const booking = toolReply({ kind: 'create_booking', reply: 'Here is the booking.', summary: 'Parkers at Sa Penya', done: true, confidence: 0.95,
  fields: { guest_name: 'The Parkers', arrival: '2027-06-10', departure: '2027-06-17', rent: 9000, house_id: 'h3', agency_id: 'direct' }, field_sources: [], unresolved: [] });

test('the Worker keeps the closed mark: a new stay in a closed villa is a question, not a card', async () => {
  const net = fakeNet({ model: () => booking });
  try {
    const body = intakeBody(said);
    body.context.houses = houses;
    const r = await call('/ai/intake', body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const p = r.json.proposal;
    assert.equal(p.kind, 'create_booking');
    assert.equal(p.done, false, 'no card to confirm');
    assert.equal(p.question && p.question.text, 'Sa Penya is closed, so nothing new can go there. You can reopen it in Settings, Villas. Which villa is this for?', JSON.stringify(p));
    assert.deepEqual(p.question.options.map(o => o.label), ['Blau', 'Sol']);
    assert.ok(!p.fields.house_id);
    // the model is told which villas take new things, and which one is closed
    const sys = sysText(net.model()[0].body);
    const villas = sys.match(/^VILLAS: (.*)$/m);
    assert.ok(villas && /Can Blau/.test(villas[1]) && /Villa Sol/.test(villas[1]) && !/Sa Penya/.test(villas[1]), villas && villas[1]);
    assert.match(sys, /^CLOSED VILLAS \(.*never file anything new there.*\): \[\{"id":"h3","label":"Sa Penya"\}\]$/m);
    // with no villa closed the instructions are as before
    const open = intakeBody(said);
    open.context.houses = houses.slice(0, 2);
    await call('/ai/intake', open);
    assert.doesNotMatch(sysText(net.model()[1].body), /CLOSED VILLAS/);
    assert.match(sysText(net.model()[1].body), /^VILLAS: .*\nAGENCIES: /m);
  } finally { net.restore(); }
});
