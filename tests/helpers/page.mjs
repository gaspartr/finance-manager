// Loads the whole app (every inline script of index.html, plus entry.js) in jsdom, with made-up
// spreadsheet answers. `net` decides what the network does and can change while a test runs.
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import {inlineScripts} from '../../scripts/check-js.mjs';
import {dialogs} from './dialog.mjs';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('index.html'), entry = read('entry.js'), d3 = read('vendor/d3-7.9.0.min.js');
const blocks = inlineScripts(html).map((b) => b.code);

export const serial = (daysAgo) => { const d = new Date(); return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(1899, 11, 30)) / 864e5) - daysAgo; };
const json = (status, body) => ({ok: status < 400, status, json: async () => body});

// What each range answers: only the portfolio total and the photo history matter here
export const gestor = ({value = 1500, photo = 0} = {}) => (range) => {
  if (range.includes('J6:K11')) return [['value (USD)', value]];
  if (range.includes('portfolio history')) return [['date', 'value (USD)'], [serial(photo + 1), 900], [serial(photo), 950]];
  return range.includes('monthly') ? [['x', serial(0)], ['total income', 1]] : [['date']];
};

export function loadPage({net = {}, local = {}, session = {}, hash = ''} = {}) {
  net = Object.assign({signal: true, status: () => 200, values: gestor()}, net);
  const trips = [], calls = [];
  const quiet = new VirtualConsole();
  quiet.on('jsdomError', (e) => { if (/navigation/i.test(e.message)) trips.push(1); });   // left for Google
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
    url: 'https://finance.example.test/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: quiet
  });
  const w = dom.window;
  w.matchMedia = w.matchMedia || (() => ({matches: false, addEventListener() {}, addListener() {}}));
  w.scrollTo = () => {}; dialogs(w);
  w.fetch = async (url) => {
    calls.push(String(url));
    if (net.hold) await net.hold;
    if (!net.signal) throw new w.TypeError('Failed to fetch');
    if (!String(url).includes('sheets.googleapis.com')) return json(204, {});
    const u = new URL(url), many = u.searchParams.getAll('ranges');
    const one = decodeURIComponent(u.pathname.split('/values/')[1] || '');
    const status = net.status(one || null);
    if (status >= 400) return json(status, {error: {message: 'made-up error ' + status}});
    if (u.pathname.endsWith('values:batchGet')) return json(200, {valueRanges: many.map((r) => ({values: net.values(r)}))});
    return json(200, one ? {values: net.values(one)} : {sheets: []});
  };
  Object.entries(local).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
  Object.entries(session).forEach(([k, v]) => w.sessionStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
  w.eval(d3);
  blocks.forEach((code) => { if (code.includes('ggApp.iniciar();')) w.eval(entry); w.eval(code); });
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const $ = (s) => w.document.querySelector(s);
  return {
    w, net, trips, calls, settle, $,
    alert: () => ($('.gg-alert').hidden ? '' : $('.gg-alert').textContent),
    duskAlert: () => ($('.dk-alert').hidden ? '' : $('.dk-alert').textContent),
    reconnect: () => $('.gg-alert [data-reconectar]'),
    signedOut: () => $('.gg').classList.contains('is-out'),
    value: () => { const r = w.dash.data('cartera_total'); return r.status === 'ok' && r.data.length ? r.data[0].Valor : null; },
    cache: () => JSON.parse(w.localStorage.getItem('gg-cache')),
    async comeBack() { w.document.dispatchEvent(new w.Event('visibilitychange')); await settle(); },
    async expire() { w.localStorage.setItem('gg-token', JSON.stringify(token(-1))); },
    async click(s) { $(s).click(); await settle(); },
    close: () => w.close()
  };
}
export const SCOPE = blocks.join('').match(/scope: '([^']+)'/)[1];
export const token = (minutes = 50) => ({token: 'FAKE', exp: Date.now() + minutes * 6e4, scope: SCOPE});
const when = (daysAgo) => { const d = new Date(Date.now() - daysAgo * 864e5), p = (n) => String(n).padStart(2, '0'); return {fecha: p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear(), hora: '10:00'}; };
export const saved = ({value = 777, photo = 0, read = 0} = {}) => ({
  sets: {cartera_total: [{Concepto: 'value (USD)', Valor: value}], historial: [{date: new Date(Date.UTC(1899, 11, 30) + serial(photo + read) * 864e5).toISOString().slice(0, 10), 'value (USD)': 950}]},
  errores: {}, leido: when(read)
});
