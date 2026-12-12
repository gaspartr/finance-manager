// What stays on screen when the session, the signal or Google fail. Whole app in jsdom, made-up data.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {loadPage, gestor, saved, token} from './helpers/page.mjs';

let p;
const start = async (o) => { p = loadPage(o); await p.settle(); return p; };
afterEach(() => { if (p) p.close(); p = null; });
const expired = (more = {}) => ({'gg-entro': '1', 'gg-token': token(-1), 'gg-cache': saved(), ...more});
const live = (more = {}) => ({'gg-entro': '1', 'gg-token': token(), ...more});

test('expired and no signal: the saved numbers, a notice and Reconnect, without leaving the page', async () => {
  await start({net: {signal: false}, local: expired()});
  assert.equal(p.trips.length, 0); assert.equal(p.signedOut(), false); assert.equal(p.value(), 777);
  assert.match(p.alert(), /No connection/); assert.ok(p.reconnect());
  assert.match(p.duskAlert(), /No connection/);
});
test('Reconnect without signal stays; with signal it goes to Google', async () => {
  await start({net: {signal: false}, local: expired()});
  await p.click('.gg-alert [data-reconectar]'); assert.equal(p.trips.length, 0);
  p.net.signal = true;
  await p.click('.gg-alert [data-reconectar]'); assert.equal(p.trips.length, 1);
});
test('expired with signal: it renews by itself, over the saved numbers', async () => {
  await start({local: expired()});
  assert.equal(p.trips.length, 1); assert.equal(p.value(), 777);
});
test('Google wants a tap to sign in: saved numbers and Reconnect instead of the sign-in screen', async () => {
  await start({local: expired({'gg-state': 'abc'}), hash: '#error=interaction_required&state=abc'});
  assert.equal(p.signedOut(), false); assert.equal(p.value(), 777);
  assert.match(p.alert(), /session expired/i); assert.ok(p.reconnect()); assert.equal(p.trips.length, 0);
});
test('expired, no signal and nothing saved: the sign-in screen says why', async () => {
  await start({net: {signal: false}, local: {'gg-entro': '1'}});
  assert.equal(p.signedOut(), true); assert.equal(p.trips.length, 0);
  assert.equal(p.$('#gg-login [data-login-senal]').hidden, false);
});
test('coming back with an expired session and no signal keeps the numbers', async () => {
  await start({local: live()});
  await p.expire(); p.net.signal = false; await p.comeBack();
  assert.equal(p.trips.length, 0); assert.equal(p.value(), 1500); assert.match(p.alert(), /No connection/);
});

for (const status of [503, 429]) test(`every range answers ${status}: numbers stay, one short message`, async () => {
  await start({local: live()});
  p.net.status = () => status; await p.click('#gg-refresh');
  assert.equal(p.value(), 1500); assert.equal(p.cache().sets.cartera_total[0].Valor, 1500);
  assert.match(p.alert(), /Google isn’t answering/); assert.doesNotMatch(p.alert(), /tabs|made-up/); assert.equal(p.reconnect(), null);
});
test('one range keeps failing with 503: nothing new is mixed with the old', async () => {
  await start({local: live()});
  p.net.values = gestor({value: 2000}); p.net.status = (r) => (r === null || r.includes('dashboard') ? 503 : 200);
  await p.click('#gg-refresh');
  assert.equal(p.value(), 1500); assert.equal(p.cache().sets.cartera_total[0].Valor, 1500);
});
test('an isolated 503 recovers range by range', async () => {
  await start({net: {status: (r) => (r === null ? 503 : 200)}, local: live()});
  assert.equal(p.value(), 1500); assert.equal(p.alert(), '');
});
test('503 in part and nothing saved: what did arrive is shown', async () => {
  await start({net: {status: (r) => (r === null || r.includes('dashboard') ? 503 : 200)}, local: live()});
  assert.equal(p.value(), 1500); assert.match(p.alert(), /Google isn’t answering/);
});
test('a 400 still points to the range that moved', async () => {
  await start({net: {status: (r) => (r === null || r.includes('portfolio history') ? 400 : 200)}, local: live()});
  assert.equal(p.value(), 1500); assert.match(p.alert(), /tabs and ranges/); assert.match(p.alert(), /historial/);
});

for (const bad of ['{broken', '"text"', 'null', '{"sets":null}']) test(`damaged cache ${bad}: the app starts and drops it`, async () => {
  await start({net: {signal: false}, local: live({'gg-cache': bad})});
  assert.equal(p.w.localStorage.getItem('gg-cache'), null); assert.equal(p.signedOut(), false);
});

test('signing out during a read: the late answer saves and shows nothing', async () => {
  let go; await start({local: live()});
  p.net.hold = new Promise((r) => { go = r; });
  p.$('#gg-refresh').click(); p.$('#gg-salir').click();
  go(); await p.settle();
  assert.equal(p.w.localStorage.getItem('gg-cache'), null); assert.equal(p.value(), null); assert.equal(p.signedOut(), true); assert.equal(p.trips.length, 0);
});
test('signing out in another tab signs this one out', async () => {
  await start({local: live()});
  p.w.localStorage.removeItem('gg-entro');
  p.w.dispatchEvent(new p.w.StorageEvent('storage', {key: 'gg-entro', oldValue: '1', newValue: null})); await p.settle();
  assert.equal(p.signedOut(), true); assert.equal(p.value(), null);
});
test('sign-in screen: "Delete this device’s data" only when there is some, and it keeps the look and language', async () => {
  await start({local: expired({'gg-state': 'abc', 'gg-lang': 'es', 'gg-estetica': 'dusk'}), session: {'gg-borrador': '{}'}, hash: '#error=access_denied&state=abc'});
  assert.equal(p.signedOut(), true);
  for (const s of ['#gg-login', '.dk-login']) assert.equal(p.$(s + ' [data-borrar]').hidden, false);
  await p.click('.dk-login [data-borrar]');
  const ls = p.w.localStorage;
  for (const k of ['gg-cache', 'gg-token', 'gg-entro']) assert.equal(ls.getItem(k), null);
  assert.equal(p.w.sessionStorage.getItem('gg-borrador'), null);
  assert.equal(ls.getItem('gg-lang'), 'es'); assert.equal(ls.getItem('gg-estetica'), 'dusk');
  assert.equal(p.$('#gg-login [data-borrar]').hidden, true);
});

for (const [photo, shown] of [[0, false], [1, false], [2, true], [3, true]]) test(`last photo ${photo} days ago: ${shown ? 'notice' : 'no notice'}`, async () => {
  await start({net: {values: gestor({photo})}, local: live()});
  if (shown) assert.match(p.alert(), new RegExp(`Last portfolio photo: ${photo} days ago`)); else assert.equal(p.alert(), '');
});
test('an old cache without signal is not a missing photo', async () => {
  await start({net: {signal: false}, local: live({'gg-cache': saved({read: 6})})});
  assert.match(p.alert(), /No connection/); assert.doesNotMatch(p.alert(), /photo/);
});

const type = async (field, value) => { const el = p.$(`[data-input="${field}"]`); el.value = value; el.dispatchEvent(new p.w.Event('input', {bubbles: true})); await p.settle(); };
test('form open and the session expires: no reload, and what was typed comes back after signing in', async () => {
  await start({local: live()});
  await p.click('.gg-fab'); await type('date', '2026-03-09');
  await p.expire(); await p.comeBack();
  assert.equal(p.trips.length, 0); assert.ok(p.$('.gg-sheet')); assert.match(p.alert(), /session expired/i);
  const draft = p.w.sessionStorage.getItem('gg-borrador'); p.close();
  await start({local: {'gg-entro': '1', 'gg-state': 'abc', 'gg-cache': saved()}, session: {'gg-borrador': draft}, hash: '#access_token=NEW&state=abc'});
  assert.equal(p.$('[data-input="date"]').value, '2026-03-09');
});
test('closing the form drops the draft; signing out too', async () => {
  await start({local: live()});
  await p.click('.gg-fab'); assert.ok(p.w.sessionStorage.getItem('gg-borrador'));
  await p.click('[data-act="close"]'); assert.equal(p.w.sessionStorage.getItem('gg-borrador'), null);
  await p.click('.gg-fab'); await p.click('#gg-salir');
  assert.equal(p.w.sessionStorage.getItem('gg-borrador'), null); assert.equal(p.$('.gg-sheet'), null);
});
test('a damaged draft is ignored', async () => {
  await start({local: live(), session: {'gg-borrador': '{oops'}});
  assert.equal(p.$('.gg-sheet'), null); assert.equal(p.value(), 1500);
});
