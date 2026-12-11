// Loads entry.js, untouched, into a minimal page (jsdom) wired to the fake Sheets API,
// and drives the "+" form the way a person would: tap, pick, type, save.
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {JSDOM} from 'jsdom';
import {fakeSheets} from './fake-sheets.mjs';

const ENTRY = readFileSync(fileURLToPath(new URL('../../entry.js', import.meta.url)), 'utf8');

// Just what entry.js looks for: the .gg root and the tab bar (Finances / Investments)
const PAGE = `<!DOCTYPE html><html><body><div class="gg">
  <div class="gg-tabs" role="tablist">
    <button class="gg-tab" data-tab="finanzas" aria-selected="true">Finances</button>
    <button class="gg-tab" data-tab="inversiones" aria-selected="false">Investments</button>
  </div></div></body></html>`;

export function loadApp(apiOpts) {
  const api = fakeSheets(apiOpts);
  const reloads = [];
  const dom = new JSDOM(PAGE, {
    url: 'https://finance.example.test/',     // made-up origin, so localStorage works
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    beforeParse(w) {
      w.GG_CONFIG = {spreadsheetId: 'FAKE-SHEET-ID', rangos: {}};
      w.ggApp = {token: () => 'fake-token', cargar: () => reloads.push(Date.now()), entrar: () => {}};
      w.fetch = api.fetch;
    }
  });
  const w = dom.window, doc = w.document;
  w.eval(ENTRY);

  // Lets the pending promises (fake fetches) run
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const q = (sel) => {
    const el = doc.querySelector(sel);
    if (!el) throw new Error('not on screen: ' + sel + '\n' + ((doc.querySelector('.gg-f-body') || {}).innerHTML || ''));
    return el;
  };
  const app = {
    window: w, api, reloads,
    async tab(name) {
      doc.querySelectorAll('.gg-tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
      await settle();
    },
    async openForm() { q('.gg-fab').click(); await settle(); },
    async pick(field, value) { q(`[data-set="${field}"][data-value="${value}"]`).click(); await settle(); },
    async type(field, value) {
      const el = q(`[data-input="${field}"]`);
      el.value = value;
      el.dispatchEvent(new w.Event('input', {bubbles: true}));
      await settle();
    },
    async save() {
      const b = q('[data-act="save"]');
      if (b.disabled) throw new Error('Save is disabled: the form is not complete');
      b.click();
      await settle();
    },
    formOpen: () => !!doc.querySelector('.gg-sheet'),
    error: () => (doc.querySelector('.gg-f-err') || {}).textContent || null,
    close: () => w.close()
  };
  return app;
}

// Reads one batchUpdate back as {sheetId, row, cols: {columnIndex: value}, color, requests}
export function decode(requests) {
  const cols = {};
  let sheetId = null, row = null, color = null;
  const val = (c) => (c.userEnteredValue ? ('numberValue' in c.userEnteredValue ? c.userEnteredValue.numberValue : c.userEnteredValue.stringValue) : undefined);
  for (const r of requests) {
    if (r.updateCells) {
      const s = r.updateCells.start;
      sheetId = s.sheetId; row = s.rowIndex + 1;
      r.updateCells.rows[0].values.forEach((c, i) => { cols[s.columnIndex + i] = val(c); });
    }
    if (r.repeatCell && r.repeatCell.cell.userEnteredFormat.backgroundColorStyle) color = r.repeatCell.cell.userEnteredFormat.backgroundColorStyle.rgbColor;
  }
  return {sheetId, row, cols, color, requests};
}

// Every column index a batchUpdate touches (values or format)
export function touchedColumns(requests) {
  const out = new Set();
  for (const r of requests) {
    if (r.updateCells) { const s = r.updateCells.start; r.updateCells.rows[0].values.forEach((_, i) => out.add(s.columnIndex + i)); }
    if (r.repeatCell) { const g = r.repeatCell.range; for (let c = g.startColumnIndex; c < g.endColumnIndex; c++) out.add(c); }
  }
  return out;
}
