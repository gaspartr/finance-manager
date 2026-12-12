// The form without a session, and drafts that were halfway through a save. Fake Sheets, made-up data.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadApp} from './helpers/app.mjs';
import {TX} from './helpers/fake-sheets.mjs';

const apps = [];
const load = (o) => { const a = loadApp(o); apps.push(a); return a; };
afterEach(() => { while (apps.length) apps.pop().close(); });
const draft = (a) => JSON.parse(a.window.sessionStorage.getItem('gg-borrador'));

test('opening the form without a session says it expired and offers to sign in', async () => {
  const a = load(); a.window.ggApp.token = () => null;
  await a.openForm();
  assert.match(a.text('.gg-f-body'), /session expired/i); assert.doesNotMatch(a.text('.gg-f-body'), /permission/);
  assert.ok(a.window.document.querySelector('[data-act="signin"]'));
});
test('signing in from the form without signal says so and keeps the form', async () => {
  const a = load(); a.window.ggApp.token = () => null; a.window.ggApp.entrar = async () => false;
  await a.openForm(); await a.act('signin');
  assert.ok(a.formOpen()); assert.match(a.text('.gg-f-body'), /No connection/);
});
test('gestor could not be read: try again without losing the form', async () => {
  const a = load(), real = a.window.fetch;
  a.window.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await a.openForm(); assert.match(a.text('.gg-f-body'), /Couldn't read gestor/);
  a.window.fetch = real; await a.act('retry');
  assert.ok(a.window.document.querySelector('[data-set="kind"]'));
});
// The page goes away and comes back: a new page, the same spreadsheet and the same draft
async function reopen(a) {
  const b = load(), saved = a.window.sessionStorage.getItem('gg-borrador');
  for (const n of a.api.rows(TX)) b.api.setRow(TX, n, a.api.row(TX, n));
  b.window.sessionStorage.setItem('gg-borrador', saved);
  b.window.ggEntry.recuperar(); await b.settle();
  return b;
}
test('a save that did reach gestor is not written again after coming back', async () => {
  const a = load(); await a.openForm();
  await a.pick('kind', 'expense'); await a.pick('category', 'Groceries'); await a.type('amount', '1500'); await a.pick('payment', 'cash');
  let sent = false;                              // the write arrives, every answer after it is lost
  a.api.intercept = async (call, answer) => { if (call.method === 'POST') { sent = true; answer(); } if (sent) throw new TypeError('Failed to fetch'); return answer(); };
  await a.save(); assert.ok(a.formOpen());
  const b = await reopen(a), before = b.api.rows(TX).length;
  assert.equal(b.value('amount'), '1500');
  await b.save();
  assert.equal(b.formOpen(), false); assert.equal(b.api.batchUpdates().length, 0); assert.equal(b.api.rows(TX).length, before);
  assert.equal(b.window.sessionStorage.getItem('gg-borrador'), null);
});
test('an edit brought back still refuses a row that changed meanwhile', async () => {
  const row = [46000, 'Made-up lunch', -900, 'expense', 'Groceries', 'cash', '', 'ARS'];
  const a = load({rows: {tx: [row]}});
  await a.edit({source: 'log', date: '2025-12-09', description: 'Made-up lunch', category: 'Groceries', 'payment method': 'cash', 'amount ARS': -900, group: 'expense', currency: 'ARS'});
  assert.ok(draft(a), a.text('.gg-f-body'));
  const b = await reopen(a); assert.equal(b.text('.gg-f-title'), 'Edit entry');
  b.api.setRow(TX, 5, [...row.slice(0, 2), -5, ...row.slice(3)]);
  while (!b.window.document.querySelector('[data-input="amount"]')) await b.act('next');
  await b.type('amount', '950'); await b.save();
  assert.match(b.error(), /changed in gestor/); assert.equal(b.api.batchUpdates().length, 0);
});
