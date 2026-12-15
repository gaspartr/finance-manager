// Brief 2026-12-14-tc-operaciones: the exchange rate a trade paid in dollars freezes in 💼 investments L.
// Typed wins; else the crypto dollar (crypto asset, bought in Binance) or the MEP of the trade's day, from
// 📸 portfolio history; no snapshot that day → the closest one before; none at all → Google Finance (I24).
// All data is made up (see helpers/fake-sheets.mjs).
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadApp, decode} from './helpers/app.mjs';

const L = 11;
// Sheet day numbers of made-up dates
const NOV30 = 46356, DEC01 = 46357, DEC09 = 46365, DEC10 = 46366;
const HISTORY = [
  {dia: NOV30, mep: 1470, cripto: 1490},
  {dia: DEC09, mep: 1475, cripto: 1495},
  {dia: DEC10, mep: 1480, cripto: 1500}
];

let app;
afterEach(() => { if (app) app.close(); app = null; });

// Investments form up to the trade step, paid in dollars
async function upToRate({asset, date, fx}, apiOpts) {
  app = loadApp(apiOpts);
  await app.tab('inversiones');
  await app.openForm();
  await app.type('date', date);
  await app.pick('kind', 'investment');
  await app.pick('side', 'buy');
  await app.pick('asset', asset);
  await app.type('qty', '1');
  await app.type('paid', '100');
  if (fx !== undefined) await app.type('fx', fx);
  await app.settle();
}
async function savedRate() {
  await app.save();
  assert.equal(app.error(), null, 'the form showed an error');
  const ups = app.api.batchUpdates();
  assert.equal(ups.length, 1, 'exactly one write to gestor');
  return decode(ups[0]).cols[L];
}
const note = () => app.text('[data-tc]');
const googleReads = () => app.api.calls.filter((c) => c.path.includes('/values:batchGet')).length;

test('crypto asset (Binance), no rate typed → L = the crypto dollar of that day', async () => {
  await upToRate({asset: 'BTC', date: '2026-12-10'}, {history: HISTORY});
  assert.match(note(), /crypto dollar of 10\/12: 1\.500/);
  assert.equal(await savedRate(), 1500);
  assert.equal(googleReads(), 0, 'Google Finance is not needed');
});

test('other asset, no rate typed → L = the MEP of that day, shown before saving', async () => {
  await upToRate({asset: 'SPY', date: '2026-12-10'}, {history: HISTORY});
  assert.match(note(), /^Suggested: MEP of 10\/12: 1\.480$/);
  assert.equal(await savedRate(), 1480);
});

test('a typed rate wins over the suggested one, and the suggestion is hidden', async () => {
  await upToRate({asset: 'SPY', date: '2026-12-10', fx: '1490'}, {history: HISTORY});
  assert.equal(note(), '');
  assert.equal(await savedRate(), 1490);
});

test('late entry: no snapshot that day → the closest one before', async () => {
  await upToRate({asset: 'SPY', date: '2026-12-01'}, {history: HISTORY});
  assert.match(note(), /MEP of 30\/11: 1\.470/);
  assert.equal(await savedRate(), 1470);
});

test('that day lacks the rate (dolarapi failed) → the closest one before that has it', async () => {
  await upToRate({asset: 'BTC', date: '2026-12-10'}, {history: [{dia: DEC09, mep: 1475, cripto: 1495}, {dia: DEC10, mep: 1480}]});
  assert.equal(await savedRate(), 1495);
});

test('no snapshot on or before that day → Google Finance (I24), with a warning', async () => {
  await upToRate({asset: 'SPY', date: '2026-11-01'}, {history: HISTORY, rates: {I24: 1180.5}});
  assert.match(note(), /Google Finance/);
  assert.ok(app.window.document.querySelector('[data-tc]').classList.contains('gg-f-warn'));
  assert.equal(await savedRate(), 1180.5);
});

test("the history can't be read → Google Finance, as before", async () => {
  await upToRate({asset: 'SPY', date: '2026-12-10'}, {history: null, rates: {I24: 1180.5}});
  assert.match(note(), /Google Finance/);
  assert.equal(await savedRate(), 1180.5);
});

test('the note follows the asset: back to another one changes the suggestion', async () => {
  await upToRate({asset: 'SPY', date: '2026-12-10'}, {history: HISTORY});
  assert.match(note(), /MEP/);
  await app.act('back');
  await app.pick('asset', 'BTC');
  await app.settle();
  assert.match(note(), /crypto dollar/);
});

test('tcSugerido (pure): the latest snapshot on or before the day that has the rate', () => {
  app = loadApp();
  const s = app.window.ggEntry.tcSugerido;
  assert.deepEqual({...s(HISTORY, DEC10, false)}, {valor: 1480, fuente: 'mep', dia: DEC10});
  assert.deepEqual({...s(HISTORY, DEC01, true)}, {valor: 1490, fuente: 'cripto', dia: NOV30});
  assert.equal(s(HISTORY, NOV30 - 1, false), null);
  assert.equal(s([], DEC10, false), null);
});
