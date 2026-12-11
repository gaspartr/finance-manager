// The "+" form (entry.js): which cells of gestor each kind of entry writes.
// Columns by index: A = 0, B = 1 … I = 8, J = 9 (the check, a formula: never written), K = 10, L = 11.
// All data is made up (see helpers/fake-sheets.mjs).
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadApp, decode, touchedColumns} from './helpers/app.mjs';
import {SHEET_IDS, TX, INV} from './helpers/fake-sheets.mjs';

const DATE = '2026-03-15', SERIAL = 46096;   // the sheet's day number for that date
const B = 1, C = 2, D = 3, E = 4, F = 5, G = 6, H = 7, I = 8, J = 9, K = 10, L = 11;

let app;
afterEach(() => { if (app) app.close(); app = null; });

// Fills the Finances form: start → category → amount (+ currency, rate, payment) → save
async function finEntry({kind, category, amount, currency, fx, payment, desc = 'Test entry'}, apiOpts) {
  app = loadApp(apiOpts);
  await app.openForm();
  await app.type('desc', desc);
  await app.type('date', DATE);
  await app.pick('kind', kind);
  await app.pick('category', category);
  await app.type('amount', amount);
  if (currency) await app.pick('currency', currency);
  if (fx !== undefined) await app.type('fx', fx);
  if (payment) await app.pick('payment', payment);
  await app.save();
  assert.equal(app.error(), null, 'the form showed an error');
  assert.equal(app.formOpen(), false, 'the form should close after saving');
  const ups = app.api.batchUpdates();
  assert.equal(ups.length, 1, 'exactly one write to gestor');
  return decode(ups[0]);
}

// Fills the Investments form: start → buy/sell → asset → quantity, currency, paid, rate or CCL → save
async function trade({side, asset, qty, cur, paid, fx, ccl, notes = 'Test trade'}, apiOpts) {
  app = loadApp(apiOpts);
  await app.tab('inversiones');
  await app.openForm();
  await app.type('desc', notes);
  await app.type('date', DATE);
  await app.pick('kind', 'investment');
  await app.pick('side', side);
  await app.pick('asset', asset);
  await app.type('qty', qty);
  if (cur) await app.pick('invCur', cur);
  await app.type('paid', paid);
  if (fx !== undefined) await app.type('fx', fx);
  if (ccl !== undefined) await app.type('ccl', ccl);
  await app.save();
  assert.equal(app.error(), null, 'the form showed an error');
  const ups = app.api.batchUpdates();
  assert.equal(ups.length, 1, 'exactly one write to gestor');
  return decode(ups[0]);
}

const rateReads = () => app.api.calls.filter((c) => c.path.includes('/values:batchGet')).length;
function neverColumnJ(w) {
  assert.ok(!touchedColumns(w.requests).has(J), 'column J of 📋 transactions must never be written');
}

test('expense in ARS → B..I of the next free row in 📋 transactions, coloured by category, no K', async () => {
  const w = await finEntry({kind: 'expense', category: 'Groceries', amount: '12.500,50', payment: 'debit card'});
  assert.equal(w.sheetId, SHEET_IDS[TX]);
  assert.equal(w.row, 8);                                   // rows 5–7 hold data → 8
  assert.deepEqual(w.cols, {[B]: SERIAL, [C]: 'Test entry', [D]: -12500.5, [E]: 'expense', [F]: 'Groceries', [G]: 'debit card', [H]: undefined, [I]: 'ARS'});
  assert.ok(Math.abs(w.color.red - 0xF9 / 255) < 1e-9, 'food colour');
  assert.equal(rateReads(), 0, 'pesos need no exchange rate');
  neverColumnJ(w);
  assert.equal(app.reloads.length, 1, 'the app reloads its data after saving');
});

test('income → positive amount, paid by transfer, no K', async () => {
  const w = await finEntry({kind: 'income', category: 'Salary', amount: '900000'});
  assert.equal(w.sheetId, SHEET_IDS[TX]);
  assert.deepEqual(w.cols, {[B]: SERIAL, [C]: 'Test entry', [D]: 900000, [E]: 'income', [F]: 'Salary', [G]: 'transfer', [H]: undefined, [I]: 'ARS'});
  neverColumnJ(w);
});

test('expense in USD with a typed rate → K = the typed rate, the dashboard is not read', async () => {
  const w = await finEntry({kind: 'expense', category: 'Fuel', amount: '40', currency: 'USD', fx: '1.250,5', payment: 'credit card'});
  assert.equal(w.cols[D], -40);
  assert.equal(w.cols[I], 'USD');
  assert.equal(w.cols[K], 1250.5);
  assert.equal(rateReads(), 0);
  neverColumnJ(w);
});

test('expense in USD without a rate → K = 📊 dashboard I24', async () => {
  const w = await finEntry({kind: 'expense', category: 'Fuel', amount: '40', currency: 'USD', payment: 'cash'}, {rates: {I24: 1180.5, I8: 1150, I9: 1145}});
  assert.equal(w.cols[K], 1180.5);
  assert.equal(rateReads(), 1);
  neverColumnJ(w);
});

test('expense in USD without a rate, I24 empty → K = I8', async () => {
  const w = await finEntry({kind: 'expense', category: 'Fuel', amount: '40', currency: 'USD', payment: 'cash'}, {rates: {I24: '', I8: 1150, I9: 1145}});
  assert.equal(w.cols[K], 1150);
  neverColumnJ(w);
});

test('expense in USD without a rate, I24 and I8 empty → K = I9', async () => {
  const w = await finEntry({kind: 'expense', category: 'Fuel', amount: '40', currency: 'USD', payment: 'cash'}, {rates: {I24: '', I8: undefined, I9: 1145}});
  assert.equal(w.cols[K], 1145);
  neverColumnJ(w);
});

test('expense in USD without any rate in the dashboard → K is not written (gestor flags it)', async () => {
  const w = await finEntry({kind: 'expense', category: 'Fuel', amount: '40', currency: 'USD', payment: 'cash'}, {rates: {I24: '', I8: '', I9: ''}});
  assert.ok(!(K in w.cols));
  neverColumnJ(w);
});

test('trade paid in USD → 💼 investments B..H, G = 1 and L = rate (I24)', async () => {
  const w = await trade({side: 'buy', asset: 'SPY', qty: '2', paid: '1.100,40'});
  assert.equal(w.sheetId, SHEET_IDS[INV]);
  assert.equal(w.row, 34);                                  // rows 32–33 hold data → 34
  assert.deepEqual(w.cols, {[B]: SERIAL, [C]: 'SPY', [D]: 'buy', [E]: 2, [F]: 1100.4, [G]: 1, [H]: 'Test trade', [L]: 1180.5});
  assert.equal(w.color, null, 'trades are not coloured');
});

test('trade paid in USD with a typed rate → L = the typed rate', async () => {
  const w = await trade({side: 'sell', asset: 'QQQ', qty: '0,5', paid: '300', fx: '1210'});
  assert.equal(w.cols[D], 'sell');
  assert.equal(w.cols[E], 0.5);
  assert.equal(w.cols[G], 1);
  assert.equal(w.cols[L], 1210);
  assert.equal(rateReads(), 0);
});

test('trade paid in ARS → G = CCL, no L', async () => {
  const w = await trade({side: 'buy', asset: 'BTC', qty: '0,01', cur: 'ARS', paid: '1.200.000', ccl: '1.200'});
  assert.equal(w.sheetId, SHEET_IDS[INV]);
  assert.deepEqual(w.cols, {[B]: SERIAL, [C]: 'BTC', [D]: 'buy', [E]: 0.01, [F]: 1200000, [G]: 1200, [H]: 'Test trade'});
  assert.equal(rateReads(), 0, 'pesos with CCL need no rate');
});

test('a folded (hidden) category in 📊 dashboard is not offered', async () => {
  app = loadApp();
  await app.openForm();
  await app.pick('kind', 'expense');
  assert.equal(app.window.document.querySelector('[data-set="category"][data-value="Old category"]'), null);
  assert.ok(app.window.document.querySelector('[data-set="category"][data-value="Groceries"]'));
});
