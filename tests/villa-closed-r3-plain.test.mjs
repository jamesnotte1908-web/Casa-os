// A villa is closed instead of deleted (migration 008, decision 19), round 3, item (c): the database's refusals in plain
// words. Migration 008 refuses in English: closing a villa that still has stays to come, a new stay in a closed villa,
// a stay of a closed villa made a stay to come again, deleting a villa with a history. The app showed that English as it
// came (db.plainError knew none of it), also to an owner who reads the app in French or Spanish. Each refusal is made
// here by the real migration, as the app's role, and read through db.plainError in English, French and Spanish.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startStack, BASELINE, migrations } from './stack/mini.mjs';
import { site } from './helpers/site.mjs';

const SQL = fs.readFileSync(new URL('../sql/migrations/008_house_closed.sql', import.meta.url), 'utf8');
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plus = n => { const d = new Date(T + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const db = await site('db.js');
// the app's language, as the site stores it (i18n.js getLang reads it on every word)
const setLang = l => localStorage.setItem('casa.lang', l);
const { fmtDay } = await site('lib.js');

let st; const said = {};
before(async () => {
  st = await startStack({ name: 'close008plain', sql: BASELINE.concat(migrations('007_security_deposit')) });
  await st.sql(SQL);
  const owner = await st.createUser({ email: 'owner-plain@casa.test', name: 'Olive Owner' });
  const ws = (await st.sql('insert into workspaces (name, owner_id) values ($1, $2) returning id', ['Villas', owner.id])).rows[0].id;
  await st.sql("insert into members (workspace_id, email, role, user_id) values ($1, $2, 'owner', $3)", [ws, owner.email, owner.id]);
  const villa = async (name, i) => (await st.sql('insert into houses (workspace_id, name, short_name, sort_order) values ($1, $2, $2, $3) returning id', [ws, name, i])).rows[0].id;
  const stay = async (house, guest, a, d, status) => (await st.sql("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, rent_cents, status, payments) values ($1, $2, $3, $4, $5, 950000, $6, '[]') returning id", [ws, house, guest, a, d, status])).rows[0].id;
  const as = (text, params) => st.sqlAs(owner.token, text, params);
  const refusal = async (text, params) => { try { await as(text, params); } catch (e) { return e; } throw new Error('not refused: ' + text); };
  const roca = await villa('Can Roca', 0), sol = await villa('Villa Sol', 1);
  await stay(sol, 'Famille Dupont', plus(20), plus(27), 'confirmed');
  await stay(sol, ' ', plus(40), plus(42), 'option');                                   // a stay with no name yet
  said.ahead = await refusal('update houses set closed_at = now() where id = $1', [sol]);
  const weber = await stay(roca, 'Familie Weber', plus(30), plus(37), 'cancelled');
  await as('update houses set closed_at = now() where id = $1', [roca]);
  said.newStay = await refusal("insert into bookings (workspace_id, house_id, guest_name, arrival, departure, rent_cents, status, payments) values ($1, $2, 'Rossi', $3, $4, 500000, 'confirmed', '[]')", [ws, roca, plus(50), plus(57)]);
  said.toCome = await refusal("update bookings set status = 'confirmed' where id = $1", [weber]);
  said.history = await refusal('delete from houses where id = $1', [roca]);
});
// (the Supabase client of db.js keeps a timer running: the process is ended once the tests are done, as in db.test.mjs)
after(async () => { setLang('en'); await st.close(); setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); });

const WORDS = {
  en: { ahead: ['This villa still has stays to come:', 'a stay', 'Cancel them or move them to another villa first.'],
    newStay: 'This villa is closed. Reopen it in Settings, Villas, to book it again.',
    toCome: 'This villa is closed, so it takes no stay to come. Reopen it in Settings, Villas, to book it again.',
    history: 'This villa has a history, so it is closed instead of deleted: its past stays in your totals.' },
  fr: { ahead: ['Cette villa a encore des séjours à venir :', 'un séjour', 'Annulez-les ou déplacez-les d’abord vers une autre villa.'],
    newStay: 'Cette villa est fermée. Rouvrez-la dans Réglages, Villas, pour la réserver à nouveau.',
    toCome: 'Cette villa est fermée, elle ne prend donc aucun séjour à venir. Rouvrez-la dans Réglages, Villas, pour la réserver à nouveau.',
    history: 'Cette villa a un historique, elle est donc fermée au lieu d’être supprimée : son passé reste dans vos totaux.' },
  es: { ahead: ['Esta villa todavía tiene estancias por venir:', 'una estancia', 'Cancélalas o pásalas antes a otra villa.'],
    newStay: 'Esta villa está cerrada. Reábrela en Ajustes, Villas, para volver a reservarla.',
    toCome: 'Esta villa está cerrada, así que no admite estancias por venir. Reábrela en Ajustes, Villas, para volver a reservarla.',
    history: 'Esta villa tiene historial, así que se cierra en lugar de eliminarse: su pasado sigue en tus totales.' }
};

for (const lang of ['en', 'fr', 'es']) {
  test(lang + ': every refusal of migration 008 reads in plain words, never the database\'s own sentence', () => {
    setLang(lang);
    const w = WORDS[lang];
    for (const k of ['newStay', 'toCome', 'history']) {
      assert.equal(said[k].code, '23514', k);
      assert.equal(db.plainError(said[k]), w[k], k + ' (the database said: ' + said[k].message + ')');
    }
    // closing a villa with stays to come: the stays are named, with their days as the app writes them
    const p = db.plainError(said.ahead);
    assert.equal(p, w.ahead[0] + ' Famille Dupont (' + fmtDay(plus(20)) + ' – ' + fmtDay(plus(27)) + '), ' + w.ahead[1] + ' (' + fmtDay(plus(40)) + ' – ' + fmtDay(plus(42)) + '). ' + w.ahead[2], 'the database said: ' + said.ahead.message);
    for (const k of Object.keys(said)) assert.ok(!/this villa|\d{4}-\d{2}-\d{2}/.test(db.plainError(said[k])), k + ': ' + db.plainError(said[k]));
  });
}
