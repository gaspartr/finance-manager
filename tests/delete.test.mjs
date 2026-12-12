// The bin in the edit form empties the entry's row in 📋 transactions: after asking, only if the row is
// still the one you opened, and never column J (a formula spills there). Made-up data.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadApp, touchedColumns} from './helpers/app.mjs';
import {TX} from './helpers/fake-sheets.mjs';

const log = (o = {}) => Object.assign([46096, 'Lunch', -5000, 'expense', 'Groceries', 'cash', '', 'ARS', 'check'], o);   // the last one is J
const shown = (o = {}) => Object.assign({date: '2026-03-15', description: 'Lunch', category: 'Groceries', 'payment method': 'cash',
  'amount ARS': -5000, 'amount USD': -5, currency: 'ARS', group: 'expense', source: 'log'}, o);
const other = (name) => log({1: name});
const isWrite = (c) => c.method === 'POST';
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const EMPTY = ['', '', '', '', '', '', '', '', 'check', ''];   // B..K with J as it was

let app;
afterEach(() => { if (app) app.close(); app = null; });
const bin = () => app.window.document.querySelector('[data-act="del"]');
async function openEdit(rows, r = shown()) { app = loadApp({rows: {tx: rows}}); await app.edit(r); assert.equal(app.error(), null); }

test('no bin when adding an entry, in either tab', async () => {
  app = loadApp();
  await app.openForm(); assert.equal(bin().hidden, true);
  await app.pick('kind', 'expense'); assert.equal(bin().hidden, true);
  await app.act('close'); await app.tab('inversiones');
  await app.openForm(); assert.equal(bin().hidden, true);
});
test('no bin when the entry could not be found', async () => {
  app = loadApp({rows: {tx: [other('Else')]}});
  await app.edit(shown());
  assert.equal(bin().hidden, true);
});
test('the bin is there on every step of an edit', async () => {
  await openEdit([log()]);
  for (let i = 0; i < 3; i++) { assert.equal(bin().hidden, false); if (i < 2) await app.act('next'); }
});
test('the bin asks first, showing the entry as gestor has it; Cancel goes back with what was typed', async () => {
  await openEdit([log()]);
  await app.type('desc', 'Typed'); await app.act('del');
  const asked = app.text('.gg-f-body');
  for (const x of ['Lunch', '15/03/2026', 'Groceries', '5.000']) assert.ok(asked.includes(x), x + ' in: ' + asked);
  assert.equal(bin().hidden, true);
  await app.act('keep');
  assert.equal(app.value('desc'), 'Typed'); assert.equal(app.api.batchUpdates().length, 0);
});
test('Delete empties B:I and K with their colour, leaves J and the other rows alone, and reloads', async () => {
  await openEdit([other('Before'), log({9: 1200}), other('After')]);
  await app.act('del'); await app.act('erase');
  assert.equal(app.formOpen(), false); assert.match(app.toast(), /deleted/i); assert.equal(app.reloads.length, 1);
  assert.deepEqual(app.api.row(TX, 6), EMPTY);
  assert.deepEqual(app.api.row(TX, 5), other('Before')); assert.deepEqual(app.api.row(TX, 7), other('After'));
  const w = app.api.batchUpdates(); assert.equal(w.length, 1);
  assert.deepEqual([...touchedColumns(w[0])].sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 10]);
  assert.ok(w[0].some((r) => r.repeatCell && /backgroundColorStyle/.test(r.repeatCell.fields) && !r.repeatCell.cell.userEnteredFormat));
});
test('the row changed in gestor since it was opened: nothing is deleted', async () => {
  for (const now of [log({2: -1}), EMPTY]) {
    await openEdit([log(), other('After')]);
    await app.act('del'); app.api.setRow(TX, 5, now); await app.act('erase');
    assert.match(app.error(), /changed in gestor/); assert.equal(app.api.batchUpdates().length, 0);
    app.close(); app = null;
  }
});
test('deleted but the answer was lost: it checks the row and says deleted', async () => {
  await openEdit([log()]);
  app.api.intercept = async (c, answer) => { const r = await answer(); return isWrite(c) ? offline() : r; };
  await app.act('del'); await app.act('erase');
  assert.equal(app.formOpen(), false); assert.match(app.toast(), /deleted/i);
});
test('deleted, then no signal at all: trying again ends well and deletes nothing else', async () => {
  await openEdit([log(), other('After')]);
  let cut = false;
  app.api.intercept = async (c, answer) => { if (cut) return offline(); const r = await answer(); if (isWrite(c)) { cut = true; return offline(); } return r; };
  await app.act('del'); await app.act('erase');
  assert.match(app.error(), /Couldn't delete/); assert.equal(app.formOpen(), true);
  app.api.intercept = null; await app.act('erase');
  assert.equal(app.formOpen(), false); assert.equal(app.api.batchUpdates().length, 1);
  assert.deepEqual(app.api.row(TX, 6), other('After'));
});
test('not deleted for lack of signal: error, and trying again deletes it', async () => {
  await openEdit([log()]);
  app.api.intercept = (c, answer) => (isWrite(c) ? offline() : answer());
  await app.act('del'); await app.act('erase');
  assert.ok(app.error()); assert.deepEqual(app.api.row(TX, 5), log());
  app.api.intercept = null; await app.act('erase');
  assert.deepEqual(app.api.row(TX, 5), EMPTY);
});
test('an edit that got saved but lost its answer can still be deleted', async () => {
  await openEdit([log()]);
  await app.type('desc', 'New'); await app.act('next'); await app.act('next');
  let cut = false;
  app.api.intercept = async (c, answer) => { if (cut) return offline(); const r = await answer(); if (isWrite(c)) { cut = true; return offline(); } return r; };
  await app.save(); assert.ok(app.error());
  app.api.intercept = null; await app.act('del'); assert.equal(app.error(), null); await app.act('erase');
  assert.equal(app.formOpen(), false); assert.deepEqual(app.api.row(TX, 5), EMPTY);
});
test('nothing closes or repeats while it deletes', async () => {
  await openEdit([log()]);
  let go; const wait = new Promise((r) => { go = r; });
  app.api.intercept = async (c, answer) => { await wait; return answer(); };
  await app.act('del'); await app.act('erase'); await app.act('erase'); await app.act('keep'); await app.act('close');
  assert.equal(app.formOpen(), true);
  go(); await app.settle();
  assert.equal(app.formOpen(), false); assert.equal(app.api.batchUpdates().length, 1);
});
test('after deleting a row in the middle, a new entry still goes under the last one', async () => {
  await openEdit([other('Before'), log(), other('After')]);
  await app.act('del'); await app.act('erase');
  await app.openForm(); await app.type('desc', 'Coffee'); await app.pick('kind', 'expense'); await app.pick('category', 'Groceries');
  await app.type('amount', '100'); await app.pick('payment', 'cash'); await app.save();
  assert.equal(app.api.row(TX, 8)[1], 'Coffee'); assert.deepEqual(app.api.row(TX, 6), EMPTY);
});
