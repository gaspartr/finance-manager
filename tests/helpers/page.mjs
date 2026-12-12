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

// A made-up gestor with everything the app asks for. `edit` receives it to rename or break something
const firstOf = (d) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), 1) - Date.UTC(1899, 11, 30)) / 864e5);
export const book = ({value = 1500, photo = 0, now = new Date(), left = 400, edit = () => {}} = {}) => {
  const today = serial(0) + Math.round((now - new Date()) / 864e5), month = firstOf(now);
  const b = {
    movimientos: [['date', 'description', 'category', 'payment method', 'amount ARS', 'group', 'month', 'source'],
      [today, 'Made-up shop', 'food', 'debit card', -500, 'expense', month, 'log'], [today, 'Made-up refund', 'car', 'cash', 300, 'expense', month, 'log'],
      [today, 'Made-up pay', 'income', 'transfer', 1000, 'income', month, 'log']],
    historico: [['x', month], ['total income', 1000], ['total expenses', 200], ['emergency fund', 100], ['investments', 300], ['monthly result', left], ['savings & investing rate', 0.4], ['invested this month (USD)', 50]],
    config: [['emergency fund target (ARS)', 9000], ['exchange rate (ARS per USD) · BNA billete, venta', 1000], ['monthly investment contribution (USD)', 80]],
    patrimonio: [['approximate net worth (USD)', 2000], ['emergency fund to date (ARS)', 6000], ['investment portfolio (USD)', value], ['credit card balance (ARS)', 70], ['emergency fund progress', 0.66]],
    clases: [['asset class', 'value (USD)', 'target', 'buy this month (USD)', 'shortfall (USD)'], ['S&P 500', 900, 0.6, 10, 10], ['Nasdaq-100', 600, 0.4, 10, 10]],
    cartera_total: [['value (USD)', value], ['value (ARS)', value * 1000], ['net invested (USD)', 1200], ['return (USD)', 300], ['return %', 0.25], ['core S&P 500 + Nasdaq-100 (USD)', value]],
    cartera: [['asset', 'name', 'asset class', 'quantity', 'price (USD)', 'value (USD)', 'invested (USD)', 'return (USD)', 'return %'], ['AAA', 'Made-up fund', 'S&P 500', 3, 500, 1500, 1200, 300, 0.25]],
    operaciones: [['date', 'asset', 'side', 'quantity', 'paid', 'CCL', 'amount (USD)'], ...[1, 2, 3, 4, 5, 6, 7].map((i) => [today - i, 'AAA', 'buy', 1, 200, 1, 200]), [today, 'BBB', 'sell', 1, 150000, 1000, -150]],
    historial: [['date', 'value (USD)'], [serial(photo + 1), 900], [serial(photo), 950]]
  };
  edit(b);
  return b;
};
const RANGES = {movimientos: 'L4:W', historico: 'C5:O50', config: 'H8:I15', patrimonio: 'H16:I22', clases: 'B5:H12', cartera_total: 'J6:K11', cartera: 'B15:J27', operaciones: 'B31:K500', historial: 'portfolio history'};
export const gestor = (o) => { const b = book(o); return (range) => b[Object.keys(RANGES).find((id) => range.includes(RANGES[id]))] || [['date']]; };

export function loadPage({net = {}, local = {}, session = {}, hash = '', now = null} = {}) {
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
  // A fixed clock for the tests that cross midnight: p.w.__now is the time, and the test moves it
  if (now) { w.__now = now.getTime(); w.eval('{ const R = Date; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(window.__now); } static now() { return window.__now; } }; }'); }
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
