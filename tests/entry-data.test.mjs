// What the "+" form writes must be exactly what was typed, once, and in the right row.
// Made-up data; the fake Sheets API remembers what is written (see helpers/fake-sheets.mjs).
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadApp, touchedColumns} from './helpers/app.mjs';
import {TX, INV} from './helpers/fake-sheets.mjs';

const SERIAL = 46096;                       // 2026-03-15
const isoIn = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
let app;
afterEach(() => { if (app) app.close(); app = null; });

const isWrite = (c) => c.method === 'POST';
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
// Never answers, unless the app gives up and aborts the request
const hang = (signal) => new Promise((_, no) => { if (signal) signal.addEventListener('abort', () => no(new Error('aborted'))); });

async function expense(amount = '100', opts, desc = 'Coffee') {
  app = loadApp(opts);
  await app.openForm();
  await app.type('desc', desc);
  await app.type('date', '2026-03-15');
  await app.pick('kind', 'expense');
  await app.pick('category', 'Groceries');
  await app.type('amount', amount);
  await app.pick('payment', 'cash');
}
async function trade(qty, opts) {
  app = loadApp(opts);
  await app.tab('inversiones');
  await app.openForm();
  await app.pick('kind', 'investment');
  await app.pick('side', 'buy');
  await app.pick('asset', 'BTC');
  await app.type('qty', qty);
  await app.type('paid', '50');
  await app.type('fx', '1200');
}

/* ---------- Numbers (AUD-01) ---------- */
for (const [typed, want] of [['0.001', 0.001], ['0.500', 0.5], ['0,001', 0.001], ['1.234', 1.234], ['1,500', 1.5], ['2', 2]]) {
  test(`quantity ${typed} → ${want}`, async () => {
    await trade(typed); await app.save();
    assert.equal(app.api.row(INV, 34)[3], want);
  });
}
for (const [typed, want] of [['1.234,56', 1234.56], ['1,234.56', 1234.56], ['0.123', 0.123], ['1.234', 1234], ['1,500,000', 1500000], ['1.500.000', 1500000], ['12500.5', 12500.5]]) {
  test(`amount ${typed} → ${want}`, async () => {
    await expense(typed); await app.save();
    assert.equal(app.api.row(TX, 8)[2], -want);
  });
}
test('the form shows the number it understood, or that it did not', async () => {
  await trade('1,500');
  assert.equal(app.text('[data-num="qty"]'), '= 1,5');
  await app.type('qty', '0.00000012');
  assert.equal(app.text('[data-num="qty"]'), '= 0,00000012');
  await app.type('qty', '1,2,3');
  assert.match(app.text('[data-num="qty"]'), /not a number/i);
  await app.type('qty', '');
  assert.equal(app.text('[data-num="qty"]'), '');
});

/* ---------- The form during a save (AUD-02) ---------- */
test('closing, going back, Escape, tapping outside or typing during a save changes nothing', async () => {
  await expense('100');
  let go; const wait = new Promise((r) => { go = r; });
  app.api.intercept = async (c, answer) => { await wait; return answer(); };
  await app.save();
  await app.act('close'); await app.act('back');
  app.window.document.dispatchEvent(new app.window.KeyboardEvent('keydown', {key: 'Escape'}));
  app.window.document.querySelector('.gg-sheet-bg').click();
  await app.type('amount', '999'); await app.pick('payment', 'transfer');
  assert.equal(app.formOpen(), true, 'still open while saving');
  go(); await app.settle();
  assert.deepEqual(app.api.row(TX, 8), [SERIAL, 'Coffee', -100, 'expense', 'Groceries', 'cash', '', 'ARS']);
  assert.equal(app.api.batchUpdates().length, 1);
  assert.equal(app.formOpen(), false);
});
test('closing the form while the lists load is not an error', async () => {
  app = loadApp();
  let go; const wait = new Promise((r) => { go = r; });
  app.api.intercept = async () => { await wait; return offline(); };
  await app.openForm(); await app.act('close');
  go(); await app.settle();
  assert.equal(app.formOpen(), false);
});

/* ---------- Lost answers, silence, collisions (AUD-03, AUD-21) ---------- */
test('written but the answer was lost: the app checks the row and says saved, with one row', async () => {
  await expense();
  app.api.intercept = async (c, answer) => { const r = await answer(); return isWrite(c) ? offline() : r; };
  await app.save();
  assert.equal(app.error(), null); assert.equal(app.formOpen(), false);
  assert.deepEqual(app.api.rows(TX), [5, 6, 7, 8]);
});
for (const what of ['retry', 'correct and retry']) {
  test(`written, then no signal at all: ${what} leaves one row`, async () => {
    await expense();
    let cut = false;
    app.api.intercept = async (c, answer) => { if (cut) return offline(); const r = await answer(); if (isWrite(c)) { cut = true; return offline(); } return r; };
    await app.save();
    assert.ok(app.error()); assert.equal(app.formOpen(), true);
    app.api.intercept = null;
    if (what !== 'retry') await app.type('amount', '250');
    await app.save();
    assert.equal(app.formOpen(), false);
    assert.deepEqual(app.api.rows(TX), [5, 6, 7, 8]);
    assert.equal(app.api.row(TX, 8)[2], what === 'retry' ? -100 : -250);
  });
}
test('correcting USD to ARS after a lost answer also clears the frozen rate', async () => {
  await expense(); await app.pick('currency', 'USD');
  let cut = false;
  app.api.intercept = async (c, answer) => { if (cut) return offline(); const r = await answer(); if (isWrite(c)) { cut = true; return offline(); } return r; };
  await app.save();
  app.api.intercept = null;
  await app.pick('currency', 'ARS'); await app.save();
  assert.deepEqual(app.api.rows(TX), [5, 6, 7, 8]);
  assert.equal(app.api.row(TX, 8)[7], 'ARS'); assert.equal(app.api.row(TX, 8)[9], '');
});
test('not written: error, and the retry uses the same row', async () => {
  await expense();
  app.api.intercept = (c, answer) => (isWrite(c) ? offline() : answer());
  await app.save();
  assert.ok(app.error()); assert.equal(app.toast(), null);
  app.api.intercept = null; await app.save();
  assert.deepEqual(app.api.rows(TX), [5, 6, 7, 8]);
});
test('Google never answers: after 20 s an error, not "Saving…" forever', async () => {
  await expense();
  app.api.intercept = (c, answer, signal) => hang(signal);
  await app.save();
  assert.equal(app.error(), null);
  assert.deepEqual(await app.timeUp(), [20000]);
  assert.ok(app.error()); assert.equal(app.canSave(), true);
  assert.equal(app.value('amount'), '100', 'what was typed is still there');
});
test('a read cut halfway is an error, never "the log is empty"', async () => {
  await expense();
  app.api.intercept = (c, answer) => (c.path.includes('B5:I3000') ? Promise.resolve({ok: true, status: 200, json: () => Promise.reject(new Error('cut'))}) : answer());
  await app.save();
  assert.ok(app.error()); assert.equal(app.api.batchUpdates().length, 0);
});
test('two devices write the same row: the one that lost says so, and the retry takes the next row', async () => {
  await expense();
  const other = [SERIAL, 'Other device', -7, 'expense', 'Fuel', 'cash', '', 'ARS'];
  app.api.intercept = async (c, answer) => { const r = await answer(); if (isWrite(c)) app.api.setRow(TX, 8, other); return r; };
  await app.save();
  assert.match(app.error(), /another entry/i); assert.equal(app.toast(), null);
  app.api.intercept = null; await app.save();
  assert.deepEqual(app.api.row(TX, 8), other);
  assert.equal(app.api.row(TX, 9)[1], 'Coffee');
});

/* ---------- Editing (AUD-04, AUD-15, AUD-20) ---------- */
const log = (o = {}) => Object.assign([SERIAL, 'Lunch', -5000, 'expense', 'Groceries', 'cash', '', 'ARS'], o);
const shown = (o = {}) => Object.assign({date: '2026-03-15', description: 'Lunch', category: 'Groceries', 'payment method': 'cash',
  'amount ARS': -5000, 'amount USD': -5, currency: 'ARS', group: 'expense', source: 'log'}, o);
async function openEdit(rows, r) { app = loadApp({rows: {tx: rows}}); await app.edit(r); assert.equal(app.error(), null); }
const toEnd = async () => { await app.act('next'); await app.act('next'); };
const written = () => { const u = app.api.batchUpdates(); assert.equal(u.length, 1, 'exactly one write'); return [...touchedColumns(u[0])].sort((a, b) => a - b); };

test('a refund (+5000 expense) keeps its sign, and only the description is written', async () => {
  await openEdit([log({2: 5000})], shown({'amount ARS': 5000}));
  await app.type('desc', 'Refund'); await toEnd(); await app.save();
  assert.deepEqual(app.api.row(TX, 5), log({1: 'Refund', 2: 5000}));
  assert.deepEqual(written(), [2]);
});
test('a refund keeps its sign when its amount changes, and takes the new type\'s sign when the type changes', async () => {
  await openEdit([log({2: 5000})], shown({'amount ARS': 5000}));
  await toEnd(); await app.type('amount', '6000'); await app.save();
  assert.equal(app.api.row(TX, 5)[2], 6000);
  app.close();
  await openEdit([log()], shown());
  await app.pick('kind', 'income'); await app.pick('category', 'Salary'); await app.save();
  assert.deepEqual(app.api.row(TX, 5), log({2: 5000, 3: 'income', 4: 'Salary', 5: 'transfer'}));
});
test('income in cash stays in cash', async () => {
  await openEdit([log({2: 900, 3: 'income', 4: 'Salary'})], shown({category: 'Salary', 'amount ARS': 900, group: 'income'}));
  await app.type('desc', 'Pay'); await toEnd(); await app.save();
  assert.equal(app.api.row(TX, 5)[5], 'cash');
});
test('a date with a time stays on its day and is not rewritten', async () => {
  await openEdit([log({0: SERIAL + 0.75})], shown());
  assert.equal(app.value('date'), '2026-03-15');
  await app.type('desc', 'x'); await toEnd(); await app.save();
  assert.equal(app.api.row(TX, 5)[0], SERIAL + 0.75);
});
test('a date kept as text is not erased', async () => {
  await openEdit([log({0: '15/3/2026'})], shown({date: '15/3/2026'}));
  await app.type('desc', 'x'); await toEnd(); await app.save();
  assert.equal(app.api.row(TX, 5)[0], '15/3/2026');
});
test('changing the date writes only the date', async () => {
  await openEdit([log()], shown());
  await app.type('date', '2026-03-16'); await toEnd(); await app.save();
  assert.equal(app.api.row(TX, 5)[0], SERIAL + 1);
  assert.deepEqual(written(), [1]);
});
test('a USD entry without a frozen rate does not get today\'s when only the description changes', async () => {
  await openEdit([log({2: -40, 7: 'USD'})], shown({'amount ARS': -40000, 'amount USD': -40, currency: 'USD'}));
  await app.type('desc', 'x'); await toEnd(); await app.save();
  assert.deepEqual(written(), [2]);
});
test('ARS → USD freezes a rate; USD → ARS clears it', async () => {
  await openEdit([log()], shown());
  await toEnd(); await app.pick('currency', 'USD'); await app.save();
  assert.deepEqual(written(), [8, 10]); assert.equal(app.api.row(TX, 5)[9], 1180.5);
  app.close();
  await openEdit([log({2: -40, 7: 'USD', 9: 1000})], shown({'amount ARS': -40000, 'amount USD': -40, currency: 'USD'}));
  await toEnd(); await app.pick('currency', 'ARS'); await app.save();
  assert.deepEqual(written(), [8, 10]); assert.equal(app.api.row(TX, 5)[9], '');
});
test('saving an edit without changes writes nothing', async () => {
  await openEdit([log()], shown());
  await toEnd(); await app.save();
  assert.equal(app.api.batchUpdates().length, 0); assert.equal(app.formOpen(), false);
});
const usd = (o) => log(Object.assign({2: -40, 7: 'USD'}, o));
test('two equal US$ 40 expenses with rates 1000 and 1400: editing the second changes the second', async () => {
  await openEdit([usd({9: 1000}), usd({9: 1400})], shown({'amount ARS': -56000, 'amount USD': -40, currency: 'USD'}));
  await app.type('desc', 'Second'); await toEnd(); await app.save();
  assert.equal(app.api.row(TX, 5)[1], 'Lunch'); assert.equal(app.api.row(TX, 6)[1], 'Second');
});
test('an expense and its equal refund: the sign tells them apart', async () => {
  await openEdit([log(), log({2: 5000})], shown({'amount ARS': 5000}));
  await app.type('desc', 'Refund'); await toEnd(); await app.save();
  assert.equal(app.api.row(TX, 5)[1], 'Lunch'); assert.equal(app.api.row(TX, 6)[1], 'Refund');
});
test('two rows it cannot tell apart: it warns and does not open; identical ones do open', async () => {
  app = loadApp({rows: {tx: [log({6: 'note A'}), log({6: 'note B'})]}});
  await app.edit(shown());
  assert.match(app.text('.gg-f-body'), /more than one/i);
  app.close();
  await openEdit([log(), log()], shown());
});
test('the row changed in gestor since it was opened: nothing is written', async () => {
  await openEdit([log()], shown());
  await app.type('desc', 'x'); await toEnd();
  app.api.setRow(TX, 5, log({2: -1}));
  await app.save();
  assert.match(app.error(), /changed in gestor/); assert.equal(app.api.batchUpdates().length, 0);
});
test('an edit whose answer was lost and then retried ends up saved', async () => {
  await openEdit([log()], shown());
  await app.type('desc', 'New'); await toEnd();
  let cut = false;
  app.api.intercept = async (c, answer) => { if (cut) return offline(); const r = await answer(); if (isWrite(c)) { cut = true; return offline(); } return r; };
  await app.save(); assert.ok(app.error());
  app.api.intercept = null; await app.save();
  assert.equal(app.formOpen(), false); assert.deepEqual(app.api.row(TX, 5), log({1: 'New'}));
});

/* ---------- Warnings and what is missing (AUD-23) ---------- */
test('Save is grey: the form says which fields are missing', async () => {
  app = loadApp();
  await app.openForm();
  await app.type('date', ''); await app.pick('kind', 'expense'); await app.pick('category', 'Groceries');
  assert.equal(app.canSave(), false);
  assert.equal(app.text('[data-missing]'), 'Missing: Date, Amount, Payment');
  await app.type('amount', '5');
  assert.equal(app.text('[data-missing]'), 'Missing: Date, Payment');
});
test('year 0026 warns, does not block, and is not turned into 1926', async () => {
  await expense(); await app.act('back'); await app.act('back');
  await app.type('date', '0026-03-15');
  assert.match(app.text('[data-warn="date"]'), /more than a year/i);
  await app.pick('kind', 'expense'); await app.pick('category', 'Groceries'); await app.pick('payment', 'cash'); await app.save();
  assert.equal(app.api.row(TX, 8)[0], Math.round((Date.parse('0026-03-15') - Date.UTC(1899, 11, 30)) / 864e5));
});
test('a normal date does not warn', async () => {
  app = loadApp(); await app.openForm();
  await app.type('date', isoIn(-30));
  assert.equal(app.text('[data-warn="date"]'), '');
});
test('a CCL or rate far from the last one read warns without blocking', async () => {
  await trade('1', {cache: {sets: {config: {'exchange rate (BNA)': 1200}}}});
  await app.pick('invCur', 'ARS'); await app.type('ccl', '500');
  assert.match(app.text('[data-warn="ccl"]'), /unusual/i); assert.equal(app.canSave(), true);
  await app.type('ccl', '1300'); assert.equal(app.text('[data-warn="ccl"]'), '');
  app.close();
  await trade('1'); await app.pick('invCur', 'ARS'); await app.type('ccl', '1');
  assert.match(app.text('[data-warn="ccl"]'), /unusual/i, 'without a known rate, under 100 warns');
});

/* ---------- Full logs and stale lists (AUD-22, AUD-24) ---------- */
test('past the last row of a log: clear error, nothing written', async () => {
  await expense('1', {usedRows: {tx: 2996}}); await app.save();
  assert.match(app.error(), /full/i); assert.equal(app.api.batchUpdates().length, 0);
  app.close();
  await trade('1', {usedRows: {inv: 469}}); await app.save();
  assert.match(app.error(), /full/i); assert.equal(app.api.batchUpdates().length, 0);
});
test('the refresh button makes the form read the lists again', async () => {
  app = loadApp();
  const reads = () => app.api.calls.filter((c) => c.path.includes('includeGridData')).length;
  await app.openForm(); await app.act('close'); await app.openForm(); await app.act('close');
  assert.equal(reads(), 1);
  const b = app.window.document.createElement('button'); b.setAttribute('data-refresh', '');
  app.window.document.querySelector('.gg').appendChild(b); b.click();
  await app.openForm();
  assert.equal(reads(), 2);
});
test('formulas to the right of an empty row do not make it look taken', async () => {
  await expense();
  app.api.setRow(TX, 8, ['', '', '', '', '', '', '', '', 'check']);      // column J
  app.api.intercept = (c, answer) => (isWrite(c) ? offline() : answer());
  await app.save();
  assert.match(app.error(), /Failed to fetch/); assert.doesNotMatch(app.error(), /another entry/);
});
