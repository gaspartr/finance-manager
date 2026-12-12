// The form by keyboard, screen reader and finger: focus, labels, leaving without losing what was typed. Made-up data.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadApp} from './helpers/app.mjs';
import {TX} from './helpers/fake-sheets.mjs';

const apps = [];
const load = (o) => { const a = loadApp(o); apps.push(a); return a; };
afterEach(() => { while (apps.length) apps.pop().close(); });
const all = (a, s) => [...a.window.document.querySelectorAll(s)];
const es = (a) => a.window.document.querySelector('.gg').classList.add('is-es');
const expense = async (a) => { await a.openForm(); await a.pick('kind', 'expense'); await a.pick('category', 'Groceries'); await a.type('amount', '1500'); await a.pick('payment', 'cash'); };
const ROW = [46000, 'Made-up lunch', -900, 'expense', 'Groceries', 'cash', '', 'ARS'];
const R = {source: 'log', date: '2025-12-09', description: 'Made-up lunch', category: 'Groceries', 'payment method': 'cash', 'amount ARS': -900, group: 'expense', currency: 'ARS'};

test('it is a modal dialog with a name, and opening twice makes only one', async () => {
  const a = load(), fab = a.window.document.querySelector('.gg-fab');
  fab.click(); fab.click(); await a.settle();
  assert.equal(all(a, '.gg-sheet').length, 1);
  const d = all(a, 'dialog[open]')[0];
  assert.equal(a.window.document.getElementById(d.getAttribute('aria-labelledby')).textContent, 'New entry');
  await a.act('close'); assert.equal(a.formOpen(), false);
});
test('focus: first field on opening, first control of each step, and back to the button on closing', async () => {
  const a = load(); a.window.document.querySelector('.gg-fab').focus(); await a.openForm();
  assert.equal(a.focus().dataset.input, 'desc');
  await a.pick('kind', 'expense'); assert.equal(a.focus().dataset.set, 'category');
  await a.pick('category', 'Groceries'); assert.equal(a.focus().dataset.input, 'amount');
  await a.act('back'); assert.equal(a.focus().dataset.set, 'category');
  await a.act('back'); await a.act('close'); if (a.formOpen()) await a.act('leave');
  assert.ok(a.focus().classList.contains('gg-fab'));
});
test('choosing without moving on keeps the focus on that option', async () => {
  const a = load(); await a.openForm(); await a.pick('kind', 'expense'); await a.pick('category', 'Groceries');
  await a.pick('payment', 'transfer'); assert.equal(a.focus().dataset.value, 'transfer');
  await a.pick('currency', 'USD'); assert.equal(a.focus().dataset.value, 'USD');
});
test('on a touch screen the first step does not bring up the keyboard', async () => {
  const a = load({touch: true}); await a.openForm();
  assert.ok(a.focus().classList.contains('gg-f-title'));
  await a.pick('kind', 'income'); await a.pick('category', 'Salary'); assert.equal(a.focus().dataset.input, 'amount');
});
test('every field has its label and every group of options its name', async () => {
  const check = (a) => {
    const d = a.window.document;
    for (const i of all(a, '.gg-f-body input')) assert.ok(i.labels.length === 1 && i.labels[0].textContent, i.dataset.input);
    for (const b of all(a, '.gg-f-body [data-set]')) { const g = b.closest('[role="group"]'); assert.ok(g && d.getElementById(g.getAttribute('aria-labelledby')).textContent, b.dataset.set); }
    for (const i of all(a, '.gg-f-body [aria-describedby]')) for (const id of i.getAttribute('aria-describedby').split(' ')) assert.ok(d.getElementById(id), id);
    const ids = all(a, '.gg-f-body [id]').map((e) => e.id); assert.equal(new Set(ids).size, ids.length);
  };
  const a = load(); await a.openForm(); check(a); await a.pick('kind', 'expense'); check(a); await a.pick('category', 'Fuel'); check(a); await a.pick('currency', 'USD'); check(a);
  const b = load(); await b.tab('inversiones'); await b.openForm(); check(b); await b.pick('kind', 'investment'); check(b); await b.pick('side', 'buy'); check(b); await b.pick('asset', 'QQQ'); check(b); await b.pick('invCur', 'ARS'); check(b);
});

for (const [how, go] of [['Escape', (a) => a.press('Escape')], ['a tap outside', (a) => a.outside()], ['✕', (a) => a.act('close')]]) {
  test(`${how}: an empty form closes, one with something typed asks first`, async () => {
    const a = load(); await a.openForm(); await go(a); assert.equal(a.formOpen(), false);
    await a.openForm(); await a.type('desc', 'made up'); await go(a);
    assert.ok(a.formOpen()); assert.equal(a.title(), 'Discard this entry?'); assert.equal(a.focus().dataset.act, 'stay');
    await a.act('stay'); assert.equal(a.value('desc'), 'made up'); assert.equal(a.focus().dataset.input, 'desc');
    await go(a); await a.act('leave'); assert.equal(a.formOpen(), false);
    assert.equal(a.window.sessionStorage.getItem('gg-borrador'), null);
  });
}
test('only choosing the type is not something to lose, not even for a saving that fills its category', async () => {
  const a = load(); await a.openForm(); await a.pick('kind', 'expense'); await a.press('Escape'); assert.equal(a.formOpen(), false);
  await a.tab('inversiones'); await a.openForm(); await a.pick('kind', 'saving'); await a.press('Escape'); assert.equal(a.formOpen(), false);
});
test('Escape over the question goes back to the form', async () => {
  const a = load(); await a.openForm(); await a.type('desc', 'made up'); await a.press('Escape'); await a.press('Escape');
  assert.equal(a.value('desc'), 'made up');
});
test('the browser closing the dialog by itself (Android back) does not lose anything', async () => {
  const a = load(); await a.openForm(); await a.type('desc', 'made up');
  const d = all(a, 'dialog')[0], c = new a.window.Event('cancel', {cancelable: true}); d.dispatchEvent(c); await a.settle();
  assert.ok(c.defaultPrevented); assert.equal(a.title(), 'Discard this entry?');
  await a.act('stay'); d.close(); await new Promise((r) => setTimeout(r, 10)); await a.settle();
  assert.ok(d.open); assert.equal(a.title(), 'Discard this entry?');
});
test('editing asks only if something changed', async () => {
  const a = load({rows: {tx: [ROW]}}); await a.edit(R); await a.press('Escape'); assert.equal(a.formOpen(), false);
  await a.edit(R); await a.type('desc', 'other'); await a.press('Escape'); assert.equal(a.title(), 'Discard the changes?');
});
test('a failed save keeps the form, with the focus on the message', async () => {
  const a = load(); await expense(a);
  a.api.intercept = async (c, answer) => { if (c.method === 'POST') return {ok: false, status: 400, json: async () => ({error: {message: 'made-up refusal'}})}; return answer(); };
  await a.save(); assert.equal(a.value('amount'), '1500'); assert.ok(a.focus().classList.contains('gg-f-err')); assert.match(a.error(), /made-up refusal/);
});
test('while it saves, nothing closes it', async () => {
  const a = load(); await expense(a); let go; const hold = new Promise((r) => { go = r; });
  a.api.intercept = async (c, answer) => { await hold; return answer(); };
  await a.save(); await a.press('Escape'); await a.outside(); all(a, 'dialog')[0].dispatchEvent(new a.window.Event('cancel', {cancelable: true})); await a.settle();
  assert.ok(a.formOpen()); assert.doesNotMatch(a.title(), /Discard/); go(); await a.settle(); assert.equal(a.formOpen(), false);
});
test('an entry that is not in the log shows only the message, never an empty new entry', async () => {
  const a = load({rows: {tx: [ROW]}}); await a.edit({...R, description: 'not there'});
  assert.equal(a.title(), 'Edit entry'); assert.match(a.text('.gg-f-body'), /Couldn't find this entry/);
  assert.equal(all(a, '.gg-f-body input').length, 0); await a.press('Escape'); assert.equal(a.formOpen(), false);
});

test('payment methods read in Spanish and reach gestor as it knows them', async () => {
  const a = load(); es(a); await a.openForm(); await a.pick('kind', 'expense'); await a.pick('category', 'Groceries');
  const seen = Object.fromEntries(all(a, '[data-set="payment"]').map((b) => [b.dataset.value, b.firstChild.textContent]));
  assert.deepEqual(seen, {cash: 'Efectivo', transfer: 'Transferencia', 'debit card': 'Tarjeta de débito', 'credit card': 'Tarjeta de crédito'});
  await a.type('amount', '1500'); await a.pick('payment', 'debit card'); await a.save();
  assert.equal(a.api.row(TX, a.api.rows(TX).at(-1))[5], 'debit card');
});
test('the bar has one part per step, and the path says what was chosen', async () => {
  const bar = (a) => [all(a, '.gg-f-segs span').length, all(a, '.gg-f-segs .is-on').length];
  const a = load(); await a.openForm(); assert.deepEqual(bar(a), [3, 1]); assert.equal(a.text('.gg-f-path'), '');
  await a.pick('kind', 'expense'); assert.deepEqual(bar(a), [3, 2]); await a.pick('category', 'Groceries');
  assert.deepEqual(bar(a), [3, 3]); assert.equal(a.text('.gg-f-path'), ' · expense › Groceries');
  assert.match(a.text('.gg-f-progress'), /Step 3 of 3/);
  const b = load(); await b.tab('inversiones'); await b.openForm(); await b.pick('kind', 'investment'); await b.pick('side', 'buy'); await b.pick('asset', 'QQQ');
  assert.deepEqual(bar(b), [4, 4]); assert.equal(b.text('.gg-f-path'), ' · buy › QQQ');
  const c = load(); await c.tab('inversiones'); await c.openForm(); await c.pick('kind', 'saving'); assert.deepEqual(bar(c), [2, 2]);
});
test('"most used" marks one clear winner only', async () => {
  const rows = (...p) => ({sets: {movimientos: p.map((x) => ({'payment method': x}))}, errores: {}, leido: null});
  const marked = async (cache) => { const a = load({cache}); await a.openForm(); await a.pick('kind', 'expense'); await a.pick('category', 'Groceries'); return all(a, '.gg-f-most').map((e) => e.closest('[data-value]').dataset.value); };
  assert.deepEqual(await marked(rows('cash', 'transfer', 'transfer')), ['transfer']);
  assert.deepEqual(await marked(rows('cash', 'transfer')), []); assert.deepEqual(await marked(rows()), []);
});
