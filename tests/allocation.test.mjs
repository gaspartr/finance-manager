// window.ggAlloc.allocation: rows of the asset-class block (💼 investments B5:H12) → donut slices.
// The function lives in its own inline <script> of index.html; we run that block alone in a sandbox.
// All figures are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {inlineScripts} from '../scripts/check-js.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = inlineScripts(html).find((b) => b.code.includes('window.ggAlloc'));
const sandbox = {window: {}};
if (block) vm.runInNewContext(block.code, sandbox);
const allocation = (rows) => {
  assert.ok(block, 'index.html has no script block defining window.ggAlloc');
  return sandbox.window.ggAlloc.allocation(rows);
};

// One row as the app reads it (header names of B5); targets and weights are fractions
const row = (cls, value, target) => ({'asset class': cls, 'target': target, 'value (USD)': value, 'current weight': null, 'drift': null});
const BLOCK = (values) => [
  row('S&P 500', values[0], 0.6), row('Nasdaq-100', values[1], 0.25), row('Stocks', values[2], 0.05),
  row('Crypto', values[3], 0.1), row('USD cash', values[4], 0),
  row('total', 1000, 1),                                             // the sheet's own total row
  row('FIMA · rest of the salary', null, 'rest')                     // row 12: outside the portfolio
];
const view = (a) => a.slices.map((s) => [s.name, s.pct, s.targetPct]);

test('normal case: 4 slices, USD cash listed as 0 % / 0 % without a slice', () => {
  const a = allocation(BLOCK([600, 250, 50, 100, 0]));
  assert.equal(a.empty, false);
  assert.equal(a.total, 1000);
  assert.deepEqual(view(a), [['S&P 500', 60, 60], ['Nasdaq-100', 25, 25], ['Stocks', 5, 5], ['Crypto', 10, 10], ['USD cash', 0, 0]]);
  assert.deepEqual(a.slices.filter((s) => s.share > 0).map((s) => s.name), ['S&P 500', 'Nasdaq-100', 'Stocks', 'Crypto']);
  assert.ok(Math.abs(a.slices[0].share - 0.6) < 1e-12);
});

test('the total row and FIMA (row 12) are left out', () => {
  const a = allocation(BLOCK([600, 250, 50, 100, 0]));
  assert.ok(!a.slices.some((s) => /total|FIMA/i.test(s.name)));
  assert.equal(a.slices.length, 5);
});

test('everything at 0 → empty, no NaN', () => {
  const a = allocation(BLOCK([0, 0, 0, 0, 0]));
  assert.equal(a.empty, true);
  assert.equal(a.total, 0);
  a.slices.forEach((s) => { assert.equal(s.share, 0); assert.equal(s.pct, 0); });
});

test('sheet not read (null, undefined, no rows) → empty', () => {
  for (const rows of [null, undefined, [], [{}]]) {
    const a = allocation(rows);
    assert.equal(a.empty, true);
    assert.equal(a.total, 0);
  }
});

test('a negative, empty or text value counts as 0 and breaks nothing', () => {
  const a = allocation(BLOCK([600, -50, null, '', 'n/a']));
  assert.equal(a.total, 600);
  assert.deepEqual(view(a).map((v) => v[1]), [100, 0, 0, 0, 0]);
  a.slices.forEach((s) => assert.ok(Number.isFinite(s.share)));
});

test('a class under 2 % still shows in the legend', () => {
  const a = allocation(BLOCK([900, 88, 12, 0, 0]));
  const stocks = a.slices.find((s) => s.name === 'Stocks');
  assert.ok(stocks.share > 0 && stocks.share < 0.02);
  assert.equal(stocks.pct, 1);                                       // 1.2 % → 1 %, and the sum stays 100
});

test('rounded legend percentages add up to 100 (largest remainder)', () => {
  for (const values of [[1, 1, 1, 0, 0], [333, 333, 334, 0, 0], [123.4, 567.8, 9.1, 300, 0.7], [600, 250, 50, 100, 0]]) {
    const a = allocation(BLOCK(values));
    assert.equal(a.slices.reduce((s, x) => s + x.pct, 0), 100, 'values ' + values);
  }
  assert.deepEqual(view(allocation(BLOCK([1, 1, 1, 0, 0]))).map((v) => v[1]), [34, 33, 33, 0, 0]);
});

test('targets as text percentages ("60%") are understood too', () => {
  const rows = [row('S&P 500', 500, '60%'), row('Crypto', 500, '40 %')];
  assert.deepEqual(view(allocation(rows)), [['S&P 500', 50, 60], ['Crypto', 50, 40]]);
});
