// window.ggCartera: ranges, market result, nights without a snapshot and money in and out of the
// portfolio chart. The functions live in their own inline <script> of index.html; we run that block
// alone in a sandbox. All figures and tickers are made up.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {inlineScripts} from '../scripts/check-js.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = inlineScripts(html).find((b) => b.code.includes('window.ggCartera = '));
const sandbox = {window: {}};
if (block) vm.runInNewContext(block.code, sandbox);
const G = () => { assert.ok(block, 'index.html has no script block defining window.ggCartera'); return sandbox.window.ggCartera; };

const foto = (fecha, valor, invertido, sinPrecio = []) => ({fecha, valor, invertido, sinPrecio});
const HOY = '2026-12-14';
// Results come from another realm (vm): compare them as plain data
const eq = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
const close = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// --- The same time-weighted return as performance.py ---

const {cases} = JSON.parse(readFileSync(new URL('../analytics/tests/fixtures/twr-cases.json', import.meta.url), 'utf8'));
for (const c of cases) {
  test(`TWR matches the Python cases: ${c.name}`, () => {
    const twr = G().twr(c.nights.map(([f, v, i]) => foto(f, v, i)));
    if (c.twr === null) assert.equal(twr, null); else close(twr, c.twr);
  });
}

// --- Market result of a range ---

test('All: the result takes the contribution out of the change in value', () => {
  const pts = G().serie([foto('2026-12-01', 100, 100), foto('2026-12-10', 150, 140), foto('2026-12-14', 160, 140)], null, HOY);
  const {usd} = G().resultado(G().tramo(pts, 'Todo', HOY).pts);
  assert.equal(usd, 20);
});

test('1D compares today\'s live value with the last snapshot before today', () => {
  const pts = G().serie([foto('2026-12-12', 150, 140), foto('2026-12-13', 160, 140)], {valor: 165, invertido: 140}, HOY);
  const t = G().tramo(pts, '1D', HOY);
  eq(t.pts.map((p) => p.fecha), ['2026-12-13', HOY]);
  const r = G().resultado(t.pts);
  assert.equal(r.usd, 5); close(r.twr, 0.03125); assert.equal(t.desde, null);
});

test('the live value replaces today\'s own snapshot', () => {
  const pts = G().serie([foto('2026-12-13', 160, 140), foto(HOY, 158, 140)], {valor: 165, invertido: 140}, HOY);
  eq(pts.map((p) => [p.fecha, p.valor, !!p.vivo]), [['2026-12-13', 160, false], [HOY, 165, true]]);
});

test('without a live value, today\'s snapshot is the last point', () => {
  const pts = G().serie([foto('2026-12-13', 160, 140), foto(HOY, 158, 140)], null, HOY);
  eq(pts.map((p) => p.valor), [160, 158]);
});

test('1M before the first snapshot starts at the first one and says so', () => {
  const pts = G().serie([foto('2026-11-20', 100, 100), foto('2026-12-13', 110, 100)], null, HOY);
  const t = G().tramo(pts, '1M', HOY);
  assert.equal(t.desde, '2026-11-20'); assert.equal(t.pts.length, 2);
});

test('1M with older data starts at the snapshot on or before a month ago', () => {
  const pts = G().serie([foto('2026-11-10', 90, 90), foto('2026-11-14', 100, 100), foto('2026-11-20', 105, 100), foto('2026-12-13', 110, 100)], null, HOY);
  const t = G().tramo(pts, '1M', HOY);
  assert.equal(t.pts[0].fecha, '2026-11-14'); assert.equal(t.desde, null);
});

test('1A with less than a year of data is still there and starts at the first snapshot', () => {
  const pts = G().serie([foto('2026-11-01', 100, 100), foto('2026-12-13', 110, 100)], null, HOY);
  assert.equal(G().tramo(pts, '1A', HOY).desde, '2026-11-01');
});

test('a month back from the 31st lands on the last day of a shorter month', () => {
  assert.equal(G().mesesAntes('2027-03-31', 1), '2027-02-28');
  assert.equal(G().mesesAntes('2026-12-14', 12), '2025-12-14');
});

test('with a single snapshot the result is unknown, never NaN', () => {
  const r = G().resultado(G().serie([foto('2026-12-13', 100, 100)], null, HOY));
  eq(r, {usd: null, twr: null});
});

// --- Nights without a snapshot ---

test('nights without a snapshot between two of them are listed', () => {
  eq(G().nochesSinFoto(['2026-12-08', '2026-12-11'], HOY), ['2026-12-09', '2026-12-10']);
});

test('today, still without a snapshot, is not a missing night', () => {
  eq(G().nochesSinFoto(['2026-12-12', '2026-12-13'], HOY), []);
  eq(G().nochesSinFoto(['2026-12-13', HOY], HOY), []);
});

// --- Money in and out ---

const TRADES = [
  {fecha: '2026-12-05', usd: 40, clase: 'Crypto'}, {fecha: '2026-12-05', usd: 0, clase: 'Crypto'},
  {fecha: '2026-12-12', usd: -50, clase: 'S&P 500'}, {fecha: '2026-12-13', usd: 30, clase: 'S&P 500'},
  {fecha: '2026-12-13', usd: -30, clase: 'Crypto'}
];

test('contributions and withdrawals by day, with their amount', () => {
  eq(G().flujos(TRADES), [{fecha: '2026-12-05', usd: 40}, {fecha: '2026-12-12', usd: -50}]);
});

test('with a class, only its own trades count', () => {
  eq(G().flujos(TRADES, 'S&P 500'), [{fecha: '2026-12-12', usd: -50}, {fecha: '2026-12-13', usd: 30}]);
});

// --- One class, from the asset history ---

const HIST = [
  {fecha: '2026-12-12', activo: 'AAA', clase: 'Crypto', valor: 100, invertido: 120, estado: 'ok'},
  {fecha: '2026-12-13', activo: 'AAA', clase: 'Crypto', valor: 110, invertido: 120, estado: 'ok'},
  {fecha: '2026-12-13', activo: 'BBB', clase: 'S&P 500', valor: 200, invertido: 180, estado: 'ok'},
  {fecha: '2026-12-13', activo: 'DDD', clase: 'Crypto', valor: '', invertido: 40, estado: 'no price'}
];

test('a class is the sum of its assets each day, and 0 on a day it wasn\'t held', () => {
  eq(G().serieClase(HIST, 'S&P 500').map((d) => [d.fecha, d.valor, d.invertido]), [['2026-12-12', 0, 0], ['2026-12-13', 200, 180]]);
  const crypto = G().serieClase(HIST, 'Crypto');
  eq(crypto.map((d) => [d.valor, d.invertido, d.sinPrecio]), [[100, 120, []], [110, 160, ['DDD']]]);
});

test('the classes are the ones in the asset history', () => {
  eq(G().clases(HIST), ['Crypto', 'S&P 500']);
  eq(G().clases([]), []);
});
