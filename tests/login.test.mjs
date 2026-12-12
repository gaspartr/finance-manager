// Coming back from Google: which return URLs sign you in. Runs the sign-in block of index.html alone in jsdom.
import {test, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {inlineScripts} from '../scripts/check-js.mjs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = inlineScripts(html).find((b) => b.code.includes('window.ggApp'));

let dom;
afterEach(() => { if (dom) dom.window.close(); dom = null; });

// Opens the app at a return URL; `expected` is the state saved before leaving for Google (null = none)
function comeBack(hash, expected) {
  dom = new JSDOM('<!DOCTYPE html><div class="gg"></div><button id="gg-salir"></button>', {
    url: 'https://finance.example.test/' + hash,
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole()      // silent: jsdom cannot navigate to Google and would say so
  });
  const w = dom.window;
  w.GG_CONFIG = {clientId: 'FAKE-CLIENT', spreadsheetId: 'FAKE-SHEET-ID', scope: 'fake-scope', rangos: {}};
  w.dash = {todo() {}, cargar() {}};
  w.fetch = () => new Promise(() => {});      // Sheets never answers: only the sign-in matters here
  if (expected !== null) w.localStorage.setItem('gg-state', expected);
  w.eval(block.code);
  w.ggApp.iniciar();
  return {
    token: w.ggApp.token(),
    saved: JSON.parse(w.localStorage.getItem('gg-token')),
    signInShown: w.document.querySelector('.gg').classList.contains('is-out'),
    hash: w.location.hash
  };
}

const rejected = [
  ['no state, none expected', '#access_token=FOREIGN', null],
  ['empty state, none expected', '#access_token=FOREIGN&state=', null],
  ['empty state, empty expected', '#access_token=FOREIGN&state=', ''],
  ['no state, one expected', '#access_token=FOREIGN', 'abc'],
  ['a different state', '#access_token=FOREIGN&state=xyz', 'abc']
];
for (const [name, hash, expected] of rejected) {
  test(`rejected: ${name}`, () => {
    const r = comeBack(hash, expected);
    assert.equal(r.saved, null, 'no token saved');
    assert.equal(r.signInShown, true);
    assert.equal(r.hash, '', 'the token does not stay in the URL');
  });
}

test('accepted: the state this device sent', () => {
  const r = comeBack('#access_token=MINE&state=abc&expires_in=3599', 'abc');
  assert.equal(r.token, 'MINE');
  assert.equal(r.signInShown, false);
  assert.equal(r.hash, '');
});

test('a token never counts as valid for more than 3600 s', () => {
  const r = comeBack('#access_token=MINE&state=abc&expires_in=999999', 'abc');
  const left = (r.saved.exp - Date.now()) / 1000;
  assert.ok(left > 3590 && left <= 3600, `${left} s left`);
});

test('each trip to Google uses a new random UUID as state', async () => {
  comeBack('', null);
  const w = dom.window, seen = [];
  w.fetch = async () => ({});                 // Google answers: there is signal
  for (let i = 0; i < 2; i++) { await w.ggApp.entrar(); seen.push(w.localStorage.getItem('gg-state')); }
  for (const s of seen) assert.match(s, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(seen[0], seen[1]);
});

test('a reload asked for during a read runs when that read ends, once', async () => {
  comeBack('#access_token=MINE&state=abc', 'abc');
  const w = dom.window, answers = [];
  w.fetch = () => new Promise((r) => answers.push(r));
  const answer = () => answers.shift()({ok: true, status: 200, json: async () => ({valueRanges: []})});
  const settle = () => new Promise((r) => setTimeout(r, 5));
  w.ggApp = null; w.localStorage.setItem('gg-token', JSON.stringify({token: 'MINE', exp: Date.now() + 3e6, scope: 'fake-scope'}));
  w.eval(block.code);
  w.ggApp.cargar(); w.ggApp.cargar(); w.ggApp.cargar();
  await settle(); assert.equal(answers.length, 1);
  answer(); await settle(); assert.equal(answers.length, 1, 'the one asked for meanwhile');
  answer(); await settle(); assert.equal(answers.length, 0);
});

test('a date with a time keeps its day, and the transactions are read to the end', () => {
  const src = block.code.match(/const serialAISO = (.*);/)[1];
  const iso = new Function('return ' + src)();
  assert.equal(iso(46096.75), '2026-03-15'); assert.equal(iso(46096), '2026-03-15');
  const config = inlineScripts(html).find((b) => b.code.includes('window.GG_CONFIG')).code;
  assert.match(config, /transactions'!L4:W"/);
});
