/* New entry: an orange button that opens a form and writes straight into gestor.
   Finances tab  → income or expense, as a row in 📋 transactions.
   Investments tab → a saving (📋 transactions) or a trade (💼 investments).
   Lists (categories, assets) are read from gestor when the form opens, and
   ordered from least used (top) to most used (bottom, nearest the thumb). */
(function () {
  const C = window.GG_CONFIG;
  const API = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(C.spreadsheetId);
  const TX = '📋 transactions', INV = '💼 investments', DASH = '📊 dashboard';
  const PAYMENTS = ['cash', 'transfer', 'debit card', 'credit card'];
  // Row colour by the category's colour code (📊 dashboard F), as the iPhone shortcut does
  const COLORS = {income: '#B6D7A8', health: '#B6D7A8', savings: '#A2C4C9', car: '#EA9999', food: '#F9CB9C',
    personal: '#B4A7D6', extra: '#D5A6BD', education: '#CFE2F3', utilities: '#FFE599', housing: '#A4C2F4'};

  const TXT = {
    en: {newFin: '+ New entry', newInv: '+ Investment or saving', title: 'New entry', titleInv: 'Investment or saving',
      date: 'Date', type: 'Type', income: 'Income', expense: 'Expense', investment: 'Investment', saving: 'Saving',
      category: 'Category', amount: 'Amount', payment: 'Payment', paidBy: 'Paid by transfer', savedBy: 'Paid by transfer',
      desc: 'Description (optional)', notes: 'Notes (optional)', side: 'Buy or sell', buy: 'Buy', sell: 'Sell', asset: 'Asset',
      qty: 'Quantity', paidIn: 'Paid in', paidUsd: 'Paid in dollars, fee included (US$; for a sale, what you received)', paid: 'Paid in pesos, fee included (ARS; for a sale, what you received)', ccl: 'CCL (pesos per dollar)', fx: 'Exchange rate (optional · blank = Google Finance)', total: 'In dollars', save: 'Save', saving_: 'Saving…',
      close: 'Close', loading: 'Loading gestor…', saved: 'Saved in gestor ✓', scope: 'The app needs permission to write in gestor. Sign in again to allow it.',
      signin: 'Sign in again', error: "Couldn't save: ", noCats: 'No categories found in 📊 dashboard.'},
    es: {newFin: '+ Nuevo registro', newInv: '+ Inversión o ahorro', title: 'Nuevo registro', titleInv: 'Inversión o ahorro',
      date: 'Fecha', type: 'Tipo', income: 'Ingreso', expense: 'Gasto', investment: 'Inversión', saving: 'Ahorro',
      category: 'Categoría', amount: 'Monto', payment: 'Medio de pago', paidBy: 'Se cobra por transferencia', savedBy: 'Por transferencia',
      desc: 'Descripción (opcional)', notes: 'Notas (opcional)', side: 'Compra o venta', buy: 'Compra', sell: 'Venta', asset: 'Activo',
      qty: 'Cantidad', paidIn: 'Pagado en', paidUsd: 'Pagado en dólares, con comisión (US$; en una venta, lo que cobraste)', paid: 'Pagado en pesos, con comisión (ARS; en una venta, lo que cobraste)', ccl: 'CCL (pesos por dólar)', fx: 'Tipo de cambio (opcional · vacío = Google Finance)', total: 'En dólares', save: 'Guardar', saving_: 'Guardando…',
      close: 'Cerrar', loading: 'Leyendo gestor…', saved: 'Guardado en gestor ✓', scope: 'La app necesita permiso para escribir en gestor. Volvé a iniciar sesión para darlo.',
      signin: 'Iniciar sesión de nuevo', error: 'No se pudo guardar: ', noCats: 'No encontré categorías en 📊 dashboard.'}
  };
  const root = () => document.querySelector('.gg');
  const t = (k) => TXT[root() && root().classList.contains('is-es') ? 'es' : 'en'][k];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const serial = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); };

  // "12.500,50", "12500.5", "1.500" → number. A dot followed by groups of 3 digits is a thousands separator.
  function parseAmount(s) {
    s = String(s || '').replace(/[ $US]/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/[.]/g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) s = s.replace(/[.]/g, '').replace(',', '.');
    else if (/^[0-9]{1,3}([.][0-9]{3})+$/.test(s)) s = s.replace(/[.]/g, '');
    return /^[0-9]*[.]?[0-9]+$/.test(s) ? Number(s) : NaN;
  }

  // How many times each value appears in what the app last read, to order the buttons
  function usage(set, column) {
    const n = {};
    try {
      const cache = JSON.parse(localStorage.getItem('gg-cache') || 'null');
      ((cache && cache.sets && cache.sets[set]) || []).forEach((r) => { const v = r[column]; if (v) n[v] = (n[v] || 0) + 1; });
    } catch (e) { /* no cache: keep gestor's order */ }
    return n;
  }
  const leastUsedFirst = (items, counts, key = (x) => x) => items.map((x, i) => ({x, i, n: counts[key(x)] || 0}))
    .sort((a, b) => a.n - b.n || a.i - b.i).map((o) => o.x);

  /* --- Talking to Google Sheets with the signed-in user's token --- */
  async function api(path, opts = {}) {
    const token = window.ggApp.token();
    if (!token) throw {auth: true};
    const r = await fetch(API + path, Object.assign({}, opts, {headers: Object.assign({Authorization: 'Bearer ' + token}, opts.body ? {'Content-Type': 'application/json'} : {})}));
    const j = await r.json().catch(() => ({}));
    if (r.status === 401) throw {auth: true};
    if (r.status === 403) throw {scope: true, message: j.error && j.error.message};
    if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status));
    return j;
  }
  let lists = null;   // read once per page load
  async function loadLists() {
    if (lists) return lists;
    const q = '?includeGridData=true&ranges=' + encodeURIComponent("'" + DASH + "'!B16:F55") + '&ranges=' + encodeURIComponent("'" + INV + "'!B16:B26") +
      '&fields=' + encodeURIComponent('sheets(properties(sheetId,title),data(rowMetadata(hiddenByUser),rowData(values(formattedValue))))');
    const [grid, all] = await Promise.all([api(q), api('?fields=' + encodeURIComponent('sheets(properties(sheetId,title))'))]);
    const ids = {};
    all.sheets.forEach((s) => { ids[s.properties.title] = s.properties.sheetId; });
    const out = {ids, income: [], expense: [], saving: [], assets: []};
    grid.sheets.forEach((s) => {
      const d = s.data && s.data[0]; if (!d) return;
      const rows = d.rowData || [], meta = d.rowMetadata || [];
      if (s.properties.title === DASH) {
        rows.forEach((row, i) => {
          const v = (row.values || []).map((c) => (c && c.formattedValue) || '');
          if (!v[0] || (meta[i] && meta[i].hiddenByUser)) return;   // folded rows are categories for later
          const cat = {name: v[0], color: COLORS[(v[4] || '').toLowerCase()] || null};
          if (out[v[3]]) out[v[3]].push(cat);                       // group in column E: income / expense / saving
        });
      } else {
        rows.forEach((row) => { const a = row.values && row.values[0] && row.values[0].formattedValue; if (a) out.assets.push(a); });
      }
    });
    lists = out;
    return out;
  }
  // Exchange rate frozen into a USD operation when you don't type one: Google Finance (📊 dashboard I24),
  // or BNA (I8) and its backup (I9) if Google Finance can't be read
  async function rateToday() {
    const j = await api('/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&ranges=' + ['I24', 'I8', 'I9'].map((c) => encodeURIComponent("'" + DASH + "'!" + c)).join('&ranges='));
    const v = (j.valueRanges || []).map((r) => r.values && r.values[0] && r.values[0][0]).find((x) => typeof x === 'number' && x > 0);
    return v || null;   // without a rate gestor falls back to today's, and its check flags the row
  }
  // The rate you typed wins; otherwise the Google Finance one
  const fxToFreeze = async () => (parseAmount(st.fx) > 0 ? parseAmount(st.fx) : rateToday());
  // First empty row under the last one with anything in it (formulas to the right don't count)
  async function nextRow(range, firstRow) {
    const j = await api('/values/' + encodeURIComponent(range));
    const vals = j.values || [];
    let last = -1;
    vals.forEach((r, i) => { if (r.some((c) => c !== '' && c !== null)) last = i; });
    return firstRow + last + 1;
  }
  const cellOf = (v) => (typeof v === 'number' ? {userEnteredValue: {numberValue: v}} : v ? {userEnteredValue: {stringValue: String(v)}} : {});
  const rgb = (hex) => ({red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255});
  // extra: {column index (A = 0): value} for cells outside the contiguous block, e.g. the frozen exchange rate
  async function writeRow(sheet, row, values, color, extra = {}) {
    const sheetId = lists.ids[sheet];
    const range = (c0, c1) => ({sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: c0, endColumnIndex: c1});
    const requests = [
      {updateCells: {start: {sheetId, rowIndex: row - 1, columnIndex: 1}, rows: [{values: values.map(cellOf)}], fields: 'userEnteredValue'}},
      {repeatCell: {range: range(1, 2), cell: {userEnteredFormat: {numberFormat: {type: 'DATE', pattern: 'dd/mm/yyyy'}}}, fields: 'userEnteredFormat.numberFormat'}}
    ];
    Object.keys(extra).forEach((c) => requests.push({updateCells: {start: {sheetId, rowIndex: row - 1, columnIndex: Number(c)}, rows: [{values: [cellOf(extra[c])]}], fields: 'userEnteredValue'}}));
    if (color) requests.push({repeatCell: {range: range(1, 1 + values.length), cell: {userEnteredFormat: {backgroundColorStyle: {rgbColor: rgb(color)}}}, fields: 'userEnteredFormat.backgroundColorStyle'}});
    await api(':batchUpdate', {method: 'POST', body: JSON.stringify({requests})});
  }

  /* --- The form --- */
  let st = null;          // what has been chosen so far
  let sheetEl = null;
  const fresh = (mode) => ({mode, date: today(), kind: null, category: null, amount: '', currency: 'ARS', payment: null,
    desc: '', side: null, asset: null, qty: '', paid: '', ccl: '', invCur: 'USD', fx: '', busy: false, error: null, needScope: false, step: 0});

  function valid() {
    if (!st.date || !st.kind) return false;
    const inUsd = st.kind === 'investment' ? st.invCur === 'USD' : st.currency === 'USD';
    if (inUsd && st.fx.trim() && !(parseAmount(st.fx) > 0)) return false;   // the rate is optional, but if typed it must be a number
    if (st.kind === 'investment') return !!st.side && !!st.asset && parseAmount(st.qty) > 0 && parseAmount(st.paid) > 0 && (st.invCur === 'USD' || parseAmount(st.ccl) > 0);
    if (!(parseAmount(st.amount) > 0)) return false;
    if (st.kind === 'saving') return !!st.category;
    return !!st.category && (st.kind === 'income' || !!st.payment);
  }
  const opt = (field, value, label, extra = '') => '<button type="button" class="gg-f-opt" data-set="' + field + '" data-value="' + esc(value) + '" aria-pressed="' + (st[field] === value) + '"' + extra + '>' + esc(label) + '</button>';
  const label = (k) => '<p class="gg-f-label">' + esc(t(k)) + '</p>';

  // The form goes step by step, like a survey: each choice moves on by itself
  function steps() {
    if (st.mode === 'inv') return st.kind === 'saving' ? ['start', 'money'] : ['start', 'side', 'asset', 'trade'];
    return ['start', 'category', 'money'];
  }
  function body() {
    if (!lists) return '<p class="gg-f-note">' + esc(st.error || t('loading')) + '</p>';
    const all = steps(), step = all[st.step];
    let h = '<p class="gg-f-progress">' + (st.step + 1) + ' / ' + all.length + '</p>';
    if (step === 'start') {
      h += label(st.mode === 'inv' ? 'notes' : 'desc') + '<input class="gg-f-input" data-input="desc" value="' + esc(st.desc) + '">';
      h += label('date') + '<input class="gg-f-input" type="date" data-input="date" value="' + esc(st.date) + '">';
      const kinds = st.mode === 'inv' ? ['investment', 'saving'] : ['income', 'expense'];
      h += label('type') + '<div class="gg-f-opts">' + kinds.map((k) => opt('kind', k, t(k), ' data-next')).join('') + '</div>';
    } else if (step === 'category') {
      const cats = leastUsedFirst(lists[st.kind], usage('movimientos', 'category'), (c) => c.name);
      h += label('category') + (cats.length ? '<div class="gg-f-opts">' + cats.map((c) => opt('category', c.name, c.name, ' data-next')).join('') + '</div>' : '<p class="gg-f-note">' + esc(t('noCats')) + '</p>');
    } else if (step === 'side') {
      h += label('side') + '<div class="gg-f-opts">' + opt('side', 'buy', t('buy'), ' data-next') + opt('side', 'sell', t('sell'), ' data-next') + '</div>';
    } else if (step === 'asset') {
      h += label('asset') + '<div class="gg-f-opts is-grid">' + leastUsedFirst(lists.assets, usage('operaciones', 'asset')).map((a) => opt('asset', a, a, ' data-next')).join('') + '</div>';
    } else if (step === 'trade') {
      h += label('qty') + '<input class="gg-f-input" inputmode="decimal" data-input="qty" value="' + esc(st.qty) + '">';
      // Investments are in dollars unless you switch to pesos (then the CCL turns it into dollars)
      h += label('paidIn') + '<div class="gg-lang" role="group" aria-label="Currency">' + ['USD', 'ARS'].map((c) => '<button class="gg-lang-btn" type="button" data-set="invCur" data-value="' + c + '" aria-pressed="' + (st.invCur === c) + '">' + c + '</button>').join('') + '</div>';
      h += label(st.invCur === 'USD' ? 'paidUsd' : 'paid') + '<input class="gg-f-input" inputmode="decimal" data-input="paid" value="' + esc(st.paid) + '">';
      if (st.invCur === 'USD') h += label('fx') + '<input class="gg-f-input" inputmode="decimal" data-input="fx" value="' + esc(st.fx) + '">';
      if (st.invCur === 'ARS') {
        h += label('ccl') + '<input class="gg-f-input" inputmode="decimal" data-input="ccl" value="' + esc(st.ccl) + '">';
        h += '<p class="gg-f-note" data-total></p>';
      }
    } else if (step === 'money') {
      h += label('amount') + '<input class="gg-f-input is-amount" inputmode="decimal" data-input="amount" placeholder="0" value="' + esc(st.amount) + '">';
      h += '<div class="gg-lang gg-f-cur" role="group" aria-label="Currency">' + ['ARS', 'USD'].map((c) => '<button class="gg-lang-btn" type="button" data-set="currency" data-value="' + c + '" aria-pressed="' + (st.currency === c) + '">' + c + '</button>').join('') + '</div>';
      if (st.currency === 'USD') h += label('fx') + '<input class="gg-f-input" inputmode="decimal" data-input="fx" value="' + esc(st.fx) + '">';
      if (st.kind === 'expense') {
        h += label('payment') + '<div class="gg-f-opts">' + leastUsedFirst(PAYMENTS, usage('movimientos', 'payment method')).map((p) => opt('payment', p, p)).join('') + '</div>';
      } else {
        h += '<p class="gg-f-note">' + esc(t(st.kind === 'income' ? 'paidBy' : 'savedBy')) + '</p>';
      }
    }
    if (st.error) h += '<p class="gg-f-err" role="alert">' + esc(st.error) + '</p>';
    if (st.needScope) h += '<button type="button" class="gg-btn gg-f-save" data-act="signin">' + esc(t('signin')) + '</button>';
    else if (st.step === all.length - 1) h += '<button type="button" class="gg-btn gg-f-save" data-act="save"' + (valid() && !st.busy ? '' : ' disabled') + '>' + esc(t(st.busy ? 'saving_' : 'save')) + '</button>';
    return h;
  }
  function render() {
    if (!sheetEl) return;
    sheetEl.querySelector('.gg-f-title').textContent = t(st.mode === 'inv' ? 'titleInv' : 'title');
    sheetEl.querySelector('.gg-f-close').setAttribute('aria-label', t('close'));
    sheetEl.querySelector('.gg-f-back').hidden = !lists || st.step === 0;
    // Saving needs no category choice when gestor has only one saving category
    if (st.kind === 'saving' && lists && lists.saving.length === 1 && !st.category) { st.category = lists.saving[0].name; }
    sheetEl.querySelector('.gg-f-body').innerHTML = body();
    refresh();
  }
  // Light update while typing (re-rendering would steal the keyboard focus)
  function refresh() {
    const b = sheetEl && sheetEl.querySelector('[data-act="save"]');
    if (b) b.disabled = !valid() || st.busy;
    const tot = sheetEl && sheetEl.querySelector('[data-total]');
    if (tot) {
      const a = parseAmount(st.paid), c = parseAmount(st.ccl);
      tot.textContent = a > 0 && c > 0 ? t('total') + ': US$ ' + (a / c).toFixed(2) : '';
    }
  }

  async function open() {
    const inv = (document.querySelector('.gg-tab[aria-selected="true"]') || {}).dataset;
    st = fresh(inv && inv.tab === 'inversiones' ? 'inv' : 'fin');
    sheetEl = document.createElement('div');
    sheetEl.className = 'gg-sheet-bg';
    sheetEl.innerHTML = '<div class="gg-sheet" role="dialog" aria-modal="true" aria-labelledby="gg-f-title"><div class="gg-f-head"><button type="button" class="gg-f-back" data-act="back" aria-label="Back" hidden>‹</button><h2 class="gg-f-title" id="gg-f-title"></h2><button type="button" class="gg-f-close" data-act="close">✕</button></div><div class="gg-f-body"></div></div>';
    root().appendChild(sheetEl);
    document.documentElement.classList.add('gg-sheet-open');
    render();
    try { await loadLists(); } catch (e) { st.error = e.scope ? t('scope') : e.auth ? t('scope') : t('error') + (e.message || e); st.needScope = !!(e.scope || e.auth); }
    render();
  }
  function close() {
    if (sheetEl) sheetEl.remove();
    sheetEl = null; st = null;
    document.documentElement.classList.remove('gg-sheet-open');
  }
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'gg-toast'; el.setAttribute('role', 'status'); el.textContent = msg;
    root().appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  async function save() {
    if (!valid() || st.busy) return;
    st.busy = true; st.error = null; refresh();
    const b = sheetEl.querySelector('[data-act="save"]'); if (b) b.textContent = t('saving_');
    try {
      if (st.kind === 'investment') {
        const row = await nextRow("'" + INV + "'!B32:H500", 32);
        // F = paid and G = CCL; the sheet works out the dollars (I = F ÷ G).
        // Paid in USD: CCL is 1 and L keeps the exchange rate (typed, or Google Finance), so the peso figure never moves.
        const usd = st.invCur === 'USD';
        const rate = usd ? await fxToFreeze() : null;
        await writeRow(INV, row, [serial(st.date), st.asset, st.side, parseAmount(st.qty), parseAmount(st.paid), usd ? 1 : parseAmount(st.ccl), st.desc.trim()], null,
          rate ? {11: rate} : {});
      } else {
        const row = await nextRow("'" + TX + "'!B5:I3000", 5);
        const amount = parseAmount(st.amount) * (st.kind === 'income' ? 1 : -1);
        const type = st.kind === 'income' ? 'income' : 'expense';       // a saving is money leaving the account
        const payment = st.kind === 'expense' ? st.payment : 'transfer';
        const cat = (lists[st.kind] || []).find((c) => c.name === st.category) || {};
        // In USD, K keeps the exchange rate (typed, or Google Finance) so the peso figure never moves
        const rate = st.currency === 'USD' ? await fxToFreeze() : null;
        await writeRow(TX, row, [serial(st.date), st.desc.trim(), amount, type, st.category, payment, '', st.currency], cat.color,
          rate ? {10: rate} : {});
      }
      close();
      toast(t('saved'));
      window.ggApp.cargar();
    } catch (e) {
      st.busy = false;
      st.needScope = !!(e.scope || e.auth);
      st.error = st.needScope ? t('scope') : t('error') + (e.message || e);
      render();
    }
  }

  /* --- Wiring --- */
  function setup() {
    const r = root(); if (!r) return;
    const fab = document.createElement('button');
    fab.type = 'button'; fab.className = 'gg-fab';
    const label = () => { fab.textContent = t(((document.querySelector('.gg-tab[aria-selected="true"]') || {}).dataset || {}).tab === 'inversiones' ? 'newInv' : 'newFin'); };
    fab.addEventListener('click', open);
    // Inside the tab bar: on phones the CSS turns it into the round "+" in the middle of the bar
    (document.querySelector('.gg-tabs') || r).appendChild(fab);
    label();
    // The label follows the tab and the language
    new MutationObserver(label).observe(r, {subtree: true, attributes: true, attributeFilter: ['aria-selected', 'class']});

    r.addEventListener('click', (ev) => {
      if (!sheetEl) return;
      if (ev.target === sheetEl) { close(); return; }                  // tap outside the sheet
      const b = ev.target.closest('[data-set], [data-act]');
      if (!b || !sheetEl.contains(b)) return;
      if (b.dataset.act === 'close') close();
      else if (b.dataset.act === 'save') save();
      else if (b.dataset.act === 'signin') window.ggApp.entrar();
      else if (b.dataset.act === 'back') { st.step = Math.max(0, st.step - 1); st.error = null; render(); }
      else {
        const f = b.dataset.set;
        st[f] = b.dataset.value;
        if (f === 'kind') { st.category = null; st.payment = null; st.side = null; st.asset = null; }
        st.error = null;
        if (b.hasAttribute('data-next')) st.step = Math.min(st.step + 1, steps().length - 1);
        render();
        // On the amount step, open the keyboard right away
        const first = b.hasAttribute('data-next') && sheetEl.querySelector('[data-input="amount"], [data-input="qty"]');
        if (first) first.focus();
      }
    });
    r.addEventListener('input', (ev) => {
      const f = ev.target.dataset && ev.target.dataset.input;
      if (!sheetEl || !f) return;
      st[f] = ev.target.value;
      refresh();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && sheetEl) close(); });
  }

  const css = document.createElement('style');
  css.textContent = [
    '.gg-fab { position: fixed; right: 16px; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 50; appearance: none; border: 0; border-radius: 999px; background: var(--gg-naranja); color: var(--gg-on-naranja); font: inherit; font-size: 15px; font-weight: 700; padding: 14px 20px; box-shadow: 0 6px 20px rgba(0,0,0,.5); cursor: pointer; }',
    '.gg.is-out .gg-fab, .gg-sheet-open .gg-fab { display: none; }',
    '.gg-sheet-bg { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.7); display: flex; align-items: flex-end; justify-content: center; }',
    '.gg-sheet { box-sizing: border-box; width: 100%; max-width: 520px; max-height: 92vh; overflow-y: auto; overscroll-behavior: contain; background: var(--color-panel); color: var(--color-fg); border: 1px solid var(--color-border-2); border-radius: 20px 20px 0 0; padding: 18px 16px calc(20px + env(safe-area-inset-bottom)); }',
    '@media (min-width: 700px) { .gg-sheet-bg { align-items: center; } .gg-sheet { border-radius: 20px; } }',
    '.gg-f-head { display: flex; align-items: center; gap: 10px; }',
    '.gg-f-title { flex: 1; margin: 0; font-size: 19px; font-weight: 700; }',
    '.gg-f-back { appearance: none; border: 0; background: var(--color-sunk); color: var(--color-fg); width: 36px; height: 36px; border-radius: 999px; font-size: 24px; line-height: 1; cursor: pointer; }',
    '.gg-f-progress { margin: 10px 0 0; font-size: 13px; font-weight: 700; color: var(--gg-naranja); }',
    '.gg-f-close { appearance: none; border: 0; background: var(--color-sunk); color: var(--color-fg); width: 36px; height: 36px; border-radius: 999px; font-size: 16px; cursor: pointer; }',
    '.gg-f-label { margin: 18px 0 8px; font-size: 14px; font-weight: 600; color: var(--color-fg-2); }',
    '.gg-f-opts { display: flex; flex-direction: column; gap: 8px; }',
    '.gg-f-opts.is-grid { display: grid; grid-template-columns: 1fr 1fr; }',
    '.gg-f-opt { appearance: none; text-align: left; background: var(--color-panel); color: var(--color-fg); border: 1px solid var(--color-border-2); border-radius: 14px; padding: 14px 16px; font: inherit; font-size: 16px; cursor: pointer; }',
    '.gg-f-opt[aria-pressed="true"] { border: 2px solid var(--gg-naranja); background: rgba(252,135,49,.12); font-weight: 700; }',
    '.gg-f-input { box-sizing: border-box; width: 100%; background: var(--color-sunk); color: var(--color-fg); border: 1px solid var(--color-border-line); border-radius: 12px; padding: 13px 14px; font: inherit; font-size: 16px; color-scheme: dark; }',
    '.gg-f-input:focus { outline: 2px solid var(--gg-naranja); outline-offset: 1px; }',
    '.gg-f-input.is-amount { font-size: 34px; font-weight: 700; font-stretch: 90%; letter-spacing: -0.02em; }',
    '.gg-f-input[type="date"] { -webkit-appearance: none; appearance: none; display: block; min-width: 0; max-width: 100%; height: 50px; text-align: left; }',
    '.gg-f-input[type="date"]::-webkit-date-and-time-value { text-align: left; }',
    '.gg-f-cur { margin-top: 10px; }',
    '.gg-f-note { margin: 14px 0 0; color: var(--color-fg-muted); font-size: 14px; }',
    '.gg-f-err { margin: 14px 0 0; color: var(--color-bad); font-size: 14px; }',
    '.gg-f-save { display: block; width: 100%; margin-top: 22px; }',
    '.gg-f-save:disabled { opacity: .35; cursor: default; }',
    '.gg-toast { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 70; background: var(--color-fg); color: var(--color-band); font-weight: 700; padding: 12px 18px; border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.5); }'
  ].join('');
  document.head.appendChild(css);
  setup();
})();
