// What each look shows is right: broken cells, signs, month change, words. Whole app in jsdom, made-up data.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadPage, gestor, token} from './helpers/page.mjs';

let p;
afterEach(() => { if (p) p.close(); p = null; });
const start = async ({sheet = {}, local = {}, now} = {}) => {
  p = loadPage({now, net: {values: gestor({...sheet, now})}, local: {'gg-entro': '1', 'gg-token': token(now ? 6e6 : 50), ...local}});
  await p.settle(); return p;
};
const es = {'gg-lang': 'es'};
const all = (s) => [...p.w.document.querySelectorAll(s)];
const text = (s) => (p.$(s) ? p.$(s).textContent : null);
const rename = (id, from, to) => (b) => { b[id].forEach((r) => r.forEach((c, i) => { if (c === from) r[i] = to; })); };

/* --- Cells and headers that broke in gestor (AUD-17) --- */
test('a healthy gestor gives no notice', async () => { await start(); assert.equal(p.alert(), ''); assert.equal(p.duskAlert(), ''); });
test('CCL renamed: no trades in a wrong currency, and the notice names the column', async () => {
  await start({sheet: {edit: rename('operaciones', 'CCL', 'rate')}});
  assert.equal(all('[data-draw="ops-rows"] tr').length, 0); assert.equal(all('[data-draw="dk-ops"] tr').length, 0);
  assert.match(p.alert(), /CCL/); assert.match(p.duskAlert(), /CCL/);
});
test('source renamed: trades are not listed as transactions, and the notice names the column', async () => {
  await start({sheet: {edit: rename('movimientos', 'source', 'origin')}});
  assert.equal(all('[data-draw="mov-rows"] tr').length, 0); assert.match(p.alert(), /source/);
});
test('a descriptive column renamed: the table stays, with a notice', async () => {
  await start({sheet: {edit: rename('movimientos', 'payment method', 'how')}});
  assert.equal(all('[data-draw="mov-rows"] tr').length, 3); assert.match(p.alert(), /payment method/);
});
test('the fund target in #N/A: a dash instead of 0 to go, the rest stays, and the notice says which', async () => {
  await start({sheet: {edit: (b) => { b.config[0][1] = '#N/A'; }}});
  assert.equal(text('[data-draw="falta"]'), '—'); assert.match(text('[data-k="emergency fund to date (ARS)"]'), /6,000/);
  assert.match(p.alert(), /emergency fund target \(ARS\)/); assert.match(p.alert(), /#N\/A/);
});
test('the saved fund in #N/A: a dash, not the whole target still to go', async () => {
  await start({sheet: {edit: (b) => { b.patrimonio[1][1] = '#N/A'; }}});
  assert.equal(text('[data-draw="falta"]'), '—');
});
test('a label renamed in the dashboard gives a notice', async () => {
  await start({sheet: {edit: rename('patrimonio', 'credit card balance (ARS)', 'card debt')}});
  assert.match(p.alert(), /credit card balance \(ARS\)/);
});
test('a row renamed in monthly history gives a notice', async () => {
  await start({sheet: {edit: rename('historico', 'total expenses', 'spent')}}); assert.match(p.alert(), /total expenses/);
});
test('#DIV/0! in the rate of a month without income is normal: no notice', async () => {
  await start({sheet: {edit: (b) => { b.historico[6][1] = '#DIV/0!'; }}}); assert.equal(p.alert(), '');
});
test('a price in #N/A gives a notice', async () => {
  await start({sheet: {edit: (b) => { b.clases[1][1] = '#N/A'; }}}); assert.match(p.alert(), /value \(USD\)/);
});
test('a broken gestor does not replace the good numbers saved on the device', async () => {
  await start({sheet: {edit: rename('operaciones', 'CCL', 'rate')}}); assert.equal(p.cache(), null);
});

/* --- The month follows the calendar (AUD-25) --- */
const dec31 = new Date(2026, 11, 31, 23, 50), jan1 = new Date(2027, 0, 1, 0, 10).getTime();
test('left open from the 31st to the 1st: coming back shows the new month', async () => {
  await start({now: dec31}); assert.equal(p.$('[data-draw="mes-select"]').value, '2026-12');
  p.w.__now = jan1; await p.comeBack();
  assert.equal(p.$('[data-draw="mes-select"]').value, '2027-01'); assert.equal(text('[data-draw="dk-mes"]'), 'January');
});
const choose = (v) => { const s = p.$('[data-draw="mes-select"]'); s.value = v; s.dispatchEvent(new p.w.Event('change')); };
test('a month chosen by hand stays after the change', async () => {
  await start({now: dec31}); choose('2026-10'); p.w.__now = jan1; await p.comeBack();
  assert.equal(p.$('[data-draw="mes-select"]').value, '2026-10');
});
test('going back to the current month by hand follows the calendar again', async () => {
  await start({now: dec31}); choose('2026-10'); choose('2026-12'); p.w.__now = jan1; await p.comeBack();
  assert.equal(p.$('[data-draw="mes-select"]').value, '2027-01');
});

/* --- Signs and words --- */
test('a month in the red says Te faltó, without the minus, in both looks', async () => {
  await start({sheet: {left: -450}, local: es});
  assert.match(text('#kpi-resultado'), /Te faltó/); assert.doesNotMatch(text('#kpi-resultado .val'), /−/);
  assert.equal(text('[data-draw="dk-sobro-lbl"]'), 'Te faltó este mes'); assert.equal(text('[data-draw="dk-sobro"]'), '450ARS');
});
test('a month in the red in English says Short by', async () => { await start({sheet: {left: -450}}); assert.match(text('#kpi-resultado'), /Short by/); });
test('a month with money left says Te sobró, once in Dusk', async () => {
  await start({local: es});
  assert.match(text('#kpi-resultado'), /Te sobró/);
  assert.equal((p.$('.dk [data-seccion="finanzas"]').textContent.match(/Te sobró/g) || []).length, 1);
});
test('Dusk: a refund has no minus, an expense does', async () => {
  await start(); const rows = all('[data-draw="dk-mov"] tr').map((r) => r.textContent);
  assert.doesNotMatch(rows.find((t) => t.includes('refund')), /−/); assert.match(rows.find((t) => t.includes('shop')), /−500/);
});
test('Dusk: a sale has its minus, a buy does not, and the chip says 5 of 8', async () => {
  await start(); const rows = all('[data-draw="dk-ops"] tr').map((r) => r.lastChild.textContent);
  assert.equal(rows[0], '−150,00'); assert.equal(rows[1], '200,00'); assert.equal(text('[data-draw="dk-ops-chip"]'), '5 of 8');
});
test('Dusk: one single box when there are no trades', async () => {
  await start({sheet: {edit: (b) => { b.operaciones.length = 1; }}});
  assert.match(text('[data-draw="dk-ops-empty"]'), /No trades yet/); assert.equal(all('[data-draw="dk-ops-empty"] .empty').length, 0);
});
test('Spanish: side and payment method in both tables, and <html lang>', async () => {
  await start({local: es});
  assert.equal(p.w.document.documentElement.lang, 'es'); assert.match(text('[data-draw="ops-rows"]'), /venta/); assert.doesNotMatch(text('[data-draw="ops-rows"]'), /sell|buy/);
  for (const d of ['mov-rows', 'dk-mov']) { assert.match(text(`[data-draw="${d}"]`), /Tarjeta de débito/); assert.doesNotMatch(text(`[data-draw="${d}"]`), /debit card/); }
  await p.click('button[data-lang="en"]'); assert.equal(p.w.document.documentElement.lang, 'en'); assert.match(text('[data-draw="mov-rows"]'), /debit card/);
});

/* --- Charts: a tap shows the value (UI-10), Dusk's area has its figures (UI-11) --- */
const tap = async (node) => { node.dispatchEvent(new p.w.MouseEvent('click', {bubbles: true, clientX: 5, clientY: 5})); await p.settle(); };
const tip = () => { const t = p.$('.gg-tip'); return !t || t.hidden ? '' : t.textContent; };
test('Dusk: tapping a category, a month and an invested month shows the value', async () => {
  await start();
  await tap(p.$('[data-draw="dk-hbar"] > div')); assert.match(tip(), /1\.000/);
  await tap([...p.$('[data-draw="dk-cols"] .cols').children].find((c) => c.children.length)); assert.match(tip(), /Expenses: ARS 200/);
  await tap(p.$('[data-draw="dk-aportes"] .is-sel')); assert.match(tip(), /US\$ 50/);
});
test('tapping elsewhere takes the value away', async () => {
  await start(); await tap(p.$('[data-draw="dk-hbar"] > div')); assert.notEqual(tip(), '');
  p.w.document.body.dispatchEvent(new p.w.Event('pointerdown', {bubbles: true})); assert.equal(tip(), '');
});
test('the donut gives its value on a tap, in both looks', async () => {
  await start();
  for (const d of ['clases-chart', 'dk-alloc']) { await tap(p.$(`[data-draw="${d}"] li`)); assert.match(tip(), /S&P 500.*900/); }
});
test('Dusk: Portfolio over time says its first and last date, minimum and maximum', async () => {
  await start(); const t = text('[data-draw="dk-area"]');
  assert.match(t, /min US\$ 900/i); assert.match(t, /max US\$ 1\.500/i); assert.equal(all('[data-draw="dk-area"] .dk-eje time').length, 2);
});

const CLASES = [['asset class', 'value (USD)', 'target', 'buy this month (USD)', 'shortfall (USD)'],
  ['S&P 500', 900, 0.6, 30, 120], ['Nasdaq-100', 600, 0.4, 0, 0], ['total', 1500, 1, 30, 120], ['FIMA · rest of the salary', '', '', 70, '']];
const conClases = {edit: (b) => { b.clases = CLASES; }};
test('Dusk says what to buy this month, with the same numbers as Volt', async () => {
  await start({sheet: conClases});
  const volt = all('[data-draw="aporte-rows"] tr').map((r) => [r.children[1].textContent, r.children[2].textContent]);
  const dusk = all('[data-draw="dk-compra"] tr').map((r) => [r.children[2].textContent, r.children[1].textContent]);
  assert.equal(dusk.length, 4); assert.deepEqual(dusk, volt);
  assert.match(dusk[0][0], /30/); assert.match(dusk[0][1], /120/);
});
test('the class detail and the phone line read well, also in Spanish', async () => {
  await start({sheet: conClases, local: es}); const r = all('[data-draw="dk-compra"] tr');
  assert.match(r[0].querySelector('.m').textContent, /^Falta al objetivo: .*120/);
  assert.equal(r[3].querySelector('b').textContent, 'FIMA'); assert.equal(r[3].querySelector('small').textContent, 'rest of the salary');
  assert.equal(r[3].querySelector('.m'), null);
});
test('without the classes table the Dusk card hides its header and says why', async () => {
  await start({sheet: {edit: (b) => { b.clases = CLASES.slice(0, 1); }}});
  const d = p.$('[data-draw="dk-compra-empty"]'); assert.equal(d.hidden, false); assert.equal(d.previousElementSibling.hidden, true); assert.notEqual(d.textContent, '');
});

/* --- Volt is Dusk's design with foil cards --- */
const look = () => ({...p.w.document.documentElement.dataset});
test('Volt is the default: Dusk design plus foil, and an unknown saved look falls back to it', async () => {
  await start(); assert.deepEqual(look(), {estetica: 'dusk', foil: ''}); p.close();
  await start({local: {'gg-estetica': 'electrica'}}); assert.equal(look().foil, '');
});
test('a saved Dusk stays Dusk, and Settings switches both ways and remembers it', async () => {
  await start({local: {'gg-estetica': 'dusk'}}); assert.equal('foil' in look(), false);
  assert.equal(p.$('.gg-look[data-estetica="dusk"]').getAttribute('aria-checked'), 'true');
  await p.click('.gg-look[data-estetica="volt"]');
  assert.equal(look().foil, ''); assert.equal(p.w.localStorage.getItem('gg-estetica'), 'volt'); assert.equal(p.$('.gg-look[data-estetica="volt"]').getAttribute('aria-checked'), 'true');
  await p.click('.gg-look[data-estetica="dusk"]'); assert.equal('foil' in look(), false); assert.equal(p.w.localStorage.getItem('gg-estetica'), 'dusk');
});
test('Volt foil: the buttons point stays put on a redraw and moves on another tab', async () => {
  await start(); const frame = () => new Promise((r) => p.w.requestAnimationFrame(() => r()));
  const spot = () => ['bx', 'by', 'ba'].map((k) => p.w.document.documentElement.style.getPropertyValue('--gg-foil-' + k)).join(' ');
  await frame(); const a = spot(); assert.match(a, /% (-11px|calc)/);
  p.w.dash.todo(); await frame(); assert.equal(spot(), a);
  await p.click('.dk .gg-tab[data-tab="inversiones"]'); await frame(); assert.notEqual(spot(), a);
});
