// A fake Google Sheets API: answers the calls entry.js makes, with no network and no OAuth.
// Every figure, name and id here is made up.
export const TX = '📋 transactions', INV = '💼 investments', DASH = '📊 dashboard';
export const SHEET_IDS = {[TX]: 101, [INV]: 202, [DASH]: 303};

// 📊 dashboard B16:F55 → name (B), group (E: income / expense / saving), colour code (F)
const CATEGORIES = [
  ['Salary', '', '', 'income', 'income'],
  ['Groceries', '', '', 'expense', 'food'],
  ['Fuel', '', '', 'expense', 'car'],
  ['Old category', '', '', 'expense', 'extra', {hidden: true}],   // folded row: must not be offered
  ['Savings', '', '', 'saving', 'savings']
];
// 💼 investments B15:D26 → the assets you can trade, under their headers; the class tells crypto (Binance) apart
const ASSETS = [['asset', 'name', 'asset class'], ['SPY', 'Index fund', 'S&P 500'], ['QQQ', 'Tech fund', 'Nasdaq-100'], ['BTC', 'Bitcoin', 'Crypto'], ['total']];
export const HIST = '📸 portfolio history';
const HIST_HEAD = ['date', 'value (USD)', 'net invested (USD)', 'value (ARS)', 'exchange rate (ARS per USD)', 'MEP (ARS per USD)', 'CCL (ARS per USD)', 'crypto dollar (ARS per USD)', 'unpriced assets'];

/**
 * opts.rates: {I24, I8, I9} for 📊 dashboard (undefined or '' = empty cell)
 * opts.history: nightly snapshots for 📸 portfolio history, [{dia, mep, cripto}] (dia = sheet day number);
 *   undefined = the tab only has its header, null = the tab can't be read
 * opts.usedRows: {tx, inv} how many rows already hold data under each log's first row
 * opts.rows: {tx, inv} the logs' real content instead of filler: arrays of cells from column B on
 * Writes are applied, so a later read sees them. To simulate trouble, set api.intercept to
 *   async (call, answer, signal) => response   where answer() does what Google normally would.
 * Returns {fetch, calls, batchUpdates(), row(sheet, n), setRow(sheet, n, cells), intercept}.
 */
export function fakeSheets(opts = {}) {
  const rates = Object.assign({I24: 1180.5, I8: 1150, I9: 1145}, opts.rates);
  const used = Object.assign({tx: 3, inv: 2}, opts.usedRows);
  const calls = [];
  const grid = {[TX]: new Map(), [INV]: new Map()};   // sheet -> row number -> cells from column B on
  const FIRST = {[TX]: 5, [INV]: 32};
  const col = (letter) => letter.charCodeAt(0) - 66;   // B = 0
  const blank = (v) => v === undefined || v === null || v === '';
  function apply(requests) {
    for (const r of requests) {
      if (!r.updateCells) continue;
      const s = r.updateCells.start, sheet = Object.keys(SHEET_IDS).find((k) => SHEET_IDS[k] === s.sheetId), n = s.rowIndex + 1;
      const cells = grid[sheet].get(n) || [];
      r.updateCells.rows[0].values.forEach((c, i) => { const v = c.userEnteredValue || {}; cells[s.columnIndex - 1 + i] = 'numberValue' in v ? v.numberValue : v.stringValue === undefined ? '' : v.stringValue; });
      grid[sheet].set(n, cells);
    }
  }
  // Like Google: no trailing empty cells or rows
  function read(sheet, c0, r0, c1, r1) {
    const out = [];
    for (let n = r0; n <= Math.min(r1, r0 + 5000); n++) {
      const cells = Array.from(grid[sheet].get(n) || []).map((v) => (blank(v) ? '' : v)).slice(col(c0), col(c1) + 1);
      while (cells.length && blank(cells[cells.length - 1])) cells.pop();
      out.push(cells);
    }
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  }

  const ok = (body) => Promise.resolve({ok: true, status: 200, json: () => Promise.resolve(body)});
  const filled = (n, width) => Array.from({length: n}, (_, i) => Array.from({length: width}, (_, j) => (j === 0 ? 46000 + i : 'x')));

  (opts.rows && opts.rows.tx || filled(used.tx, 8)).forEach((r, i) => grid[TX].set(FIRST[TX] + i, [...r]));
  (opts.rows && opts.rows.inv || filled(used.inv, 7)).forEach((r, i) => grid[INV].set(FIRST[INV] + i, [...r]));

  function route(path, init) {
    const url = decodeURIComponent(path);
    if (init && init.method === 'POST' && url.endsWith(':batchUpdate')) { apply(JSON.parse(init.body).requests); return ok({replies: []}); }
    if (url.includes('includeGridData=true')) {
      const dashRows = CATEGORIES.map((r) => ({values: r.slice(0, 5).map((v) => ({formattedValue: v}))}));
      const dashMeta = CATEGORIES.map((r) => ({hiddenByUser: !!(r[5] && r[5].hidden)}));
      return ok({sheets: [
        {properties: {sheetId: SHEET_IDS[DASH], title: DASH}, data: [{rowData: dashRows, rowMetadata: dashMeta}]},
        {properties: {sheetId: SHEET_IDS[INV], title: INV}, data: [{rowData: ASSETS.map((r) => ({values: r.map((v) => ({formattedValue: v}))})), rowMetadata: []}]}
      ]});
    }
    if (url.includes('?fields=sheets(properties(sheetId,title))')) {
      return ok({sheets: Object.entries(SHEET_IDS).map(([title, sheetId]) => ({properties: {sheetId, title}}))});
    }
    if (url.includes('/values:batchGet')) {
      return ok({valueRanges: ['I24', 'I8', 'I9'].map((c) => {
        const v = rates[c];
        return v === undefined || v === '' ? {range: `'${DASH}'!${c}`} : {range: `'${DASH}'!${c}`, values: [[v]]};
      })});
    }
    if (url.includes("'" + HIST + "'!")) {
      if (opts.history === null) return Promise.resolve({ok: false, status: 400, json: () => Promise.resolve({error: {message: 'fake API: unable to parse range'}})});
      const rows = (opts.history || []).map((f) => [f.dia, 1000, 900, '', 1200, f.mep === undefined ? '' : f.mep, 1250, f.cripto === undefined ? '' : f.cripto]);
      return ok({values: [HIST_HEAD, ...rows]});
    }
    const m = url.match(/\/values\/'([^']+)'!([A-Z])(\d+):([A-Z])(\d+)/);
    if (m && grid[m[1]]) return ok({values: read(m[1], m[2], Number(m[3]), m[4], Number(m[5]))});
    return Promise.resolve({ok: false, status: 404, json: () => Promise.resolve({error: {message: 'fake API: no route for ' + url}})});
  }

  const fetch = (url, init = {}) => {
    const path = String(url).replace(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/[^/?:]+/, '');
    const call = {path: decodeURIComponent(path), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null};
    calls.push(call);
    return api.intercept ? api.intercept(call, () => route(path, init), init.signal) : route(path, init);
  };
  const api = {intercept: null, fetch, calls, row: (sheet, n) => Array.from(grid[sheet].get(n) || []), setRow: (sheet, n, cells) => grid[sheet].set(n, [...cells]),
    rows: (sheet) => [...grid[sheet].entries()].filter(([, c]) => c.some((v) => !blank(v))).map(([n]) => n),
    batchUpdates: () => calls.filter((c) => c.method === 'POST').map((c) => c.body.requests)};
  return api;
}
