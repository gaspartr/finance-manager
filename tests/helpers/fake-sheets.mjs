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
// 💼 investments B16:B26 → the assets you can trade
const ASSETS = ['SPY', 'QQQ', 'BTC'];

/**
 * opts.rates: {I24, I8, I9} for 📊 dashboard (undefined or '' = empty cell)
 * opts.usedRows: {tx, inv} how many rows already hold data under each log's first row
 * Returns {fetch, calls, batchUpdates()}.
 */
export function fakeSheets(opts = {}) {
  const rates = Object.assign({I24: 1180.5, I8: 1150, I9: 1145}, opts.rates);
  const used = Object.assign({tx: 3, inv: 2}, opts.usedRows);
  const calls = [];

  const ok = (body) => Promise.resolve({ok: true, status: 200, json: () => Promise.resolve(body)});
  const filled = (n, width) => Array.from({length: n}, (_, i) => Array.from({length: width}, (_, j) => (j === 0 ? 46000 + i : 'x')));

  function route(path, init) {
    const url = decodeURIComponent(path);
    if (init && init.method === 'POST' && url.endsWith(':batchUpdate')) return ok({replies: []});
    if (url.includes('includeGridData=true')) {
      const dashRows = CATEGORIES.map((r) => ({values: r.slice(0, 5).map((v) => ({formattedValue: v}))}));
      const dashMeta = CATEGORIES.map((r) => ({hiddenByUser: !!(r[5] && r[5].hidden)}));
      return ok({sheets: [
        {properties: {sheetId: SHEET_IDS[DASH], title: DASH}, data: [{rowData: dashRows, rowMetadata: dashMeta}]},
        {properties: {sheetId: SHEET_IDS[INV], title: INV}, data: [{rowData: ASSETS.map((a) => ({values: [{formattedValue: a}]})), rowMetadata: []}]}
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
    if (url.includes(`/values/'${TX}'!B5:I3000`)) return ok({values: filled(used.tx, 8)});
    if (url.includes(`/values/'${INV}'!B32:H500`)) return ok({values: filled(used.inv, 7)});
    return Promise.resolve({ok: false, status: 404, json: () => Promise.resolve({error: {message: 'fake API: no route for ' + url}})});
  }

  const fetch = (url, init = {}) => {
    const path = String(url).replace(/^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/[^/?:]+/, '');
    calls.push({path: decodeURIComponent(path), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null});
    return route(path, init);
  };
  return {fetch, calls, batchUpdates: () => calls.filter((c) => c.method === 'POST').map((c) => c.body.requests)};
}
