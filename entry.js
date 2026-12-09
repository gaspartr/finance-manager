/* New entry: an orange button that opens a form and writes straight into gestor.
   Finances tab  → income or expense, as a row in 📋 transactions.
   Investments tab → a saving (📋 transactions) or a trade (💼 investments).
   Lists (categories, assets) are read from gestor when the form opens, and
   ordered from least used (top) to most used (bottom, nearest the thumb).
   Edit: the pencil on a row of "Latest transactions" opens the same form, filled in from
   that row of the log (📋 transactions B:K), and saves over it. */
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
      signin: 'Sign in again', error: "Couldn't save: ", noCats: 'No categories found in 📊 dashboard.',
      titleEdit: 'Edit entry', next: 'Next', updated: 'Updated in gestor ✓', edit: 'Edit',
      notFound: "Couldn't find this entry in the log of 📋 transactions (B:I). Refresh the data and try again.",
      changed: 'This row changed in gestor since you opened it, so nothing was saved. Refresh the data and try again.'},
    es: {newFin: '+ Nuevo registro', newInv: '+ Inversión o ahorro', title: 'Nuevo registro', titleInv: 'Inversión o ahorro',
      date: 'Fecha', type: 'Tipo', income: 'Ingreso', expense: 'Gasto', investment: 'Inversión', saving: 'Ahorro',
      category: 'Categoría', amount: 'Monto', payment: 'Medio de pago', paidBy: 'Se cobra por transferencia', savedBy: 'Por transferencia',
      desc: 'Descripción (opcional)', notes: 'Notas (opcional)', side: 'Compra o venta', buy: 'Compra', sell: 'Venta', asset: 'Activo',
      qty: 'Cantidad', paidIn: 'Pagado en', paidUsd: 'Pagado en dólares, con comisión (US$; en una venta, lo que cobraste)', paid: 'Pagado en pesos, con comisión (ARS; en una venta, lo que cobraste)', ccl: 'CCL (pesos por dólar)', fx: 'Tipo de cambio (opcional · vacío = Google Finance)', total: 'En dólares', save: 'Guardar', saving_: 'Guardando…',
      close: 'Cerrar', loading: 'Leyendo gestor…', saved: 'Guardado en gestor ✓', scope: 'La app necesita permiso para escribir en gestor. Volvé a iniciar sesión para darlo.',
      signin: 'Iniciar sesión de nuevo', error: 'No se pudo guardar: ', noCats: 'No encontré categorías en 📊 dashboard.',
      titleEdit: 'Editar registro', next: 'Siguiente', updated: 'Actualizado en gestor ✓', edit: 'Editar',
      notFound: 'No encontré este registro en la carga de 📋 transactions (B:I). Actualizá los datos y probá de nuevo.',
      changed: 'Esta fila cambió en gestor desde que la abriste, así que no guardé nada. Actualizá los datos y probá de nuevo.'}
  };
  const root = () => document.querySelector('.gg');
  const t = (k) => TXT[root() && root().classList.contains('is-es') ? 'es' : 'en'][k];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const serial = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); };
  const isoOf = (n) => (typeof n === 'number' ? new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10) : String(n || '').trim());
  // A number as you'd type it here: "12500,5" (parseAmount reads it back the same)
  const typed = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('es-AR', {maximumFractionDigits: 6, useGrouping: false}) : '');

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
  /* --- Finding the log row behind a row of "Latest transactions" ---
     The table reads 📋 transactions L:W, a formula that merges and sorts the log, so it doesn't say
     which row of B:I each line came from. We look it up by its content. */
  const LOG_FIRST = 5;
  const text = (v) => String(v === null || v === undefined ? '' : v).trim();
  // B..K of one row, as compared before saving (J, the check, is left out: it's a formula)
  const snapshot = (v) => JSON.stringify([0, 1, 2, 3, 4, 5, 6, 7, 9].map((i) => (v[i] === undefined ? '' : v[i])));
  async function readLog(range) {
    const j = await api('/values/' + encodeURIComponent(range) + '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
    return j.values || [];
  }
  function matches(r, v) {
    const cur = text(v[7]) || 'ARS';
    if (isoOf(v[0]) !== text(r['date'])) return false;
    if (text(v[1]) !== text(r['description']) || text(v[4]) !== text(r['category'])) return false;
    if (text(v[5]) !== text(r['payment method']) || cur !== (text(r['currency']) || 'ARS')) return false;
    const amt = Math.abs(Number(v[2]));
    const shown = Math.abs(Number(cur === 'USD' ? r['amount USD'] : r['amount ARS']));
    return Number.isFinite(amt) && Number.isFinite(shown) && Math.abs(amt - shown) < 0.01;
  }
  async function findLogRow(r) {
    const vals = await readLog("'" + TX + "'!B" + LOG_FIRST + ':K3000');
    const i = vals.findIndex((v) => matches(r, v));   // identical twins: the first one, same content anyway
    return i < 0 ? null : {row: LOG_FIRST + i, values: vals[i]};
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
    desc: '', side: null, asset: null, qty: '', paid: '', ccl: '', invCur: 'USD', fx: '', busy: false, error: null, needScope: false, step: 0,
    loading: false, edit: null});   // edit: {row, values} of the log row being edited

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
  const stepDone = (step) => (step === 'start' ? !!st.date && !!st.kind : step === 'category' ? !!st.category : true);
  function body() {
    if (!lists || st.loading) return '<p class="gg-f-note">' + esc(st.error || t('loading')) + '</p>';
    const all = steps(), step = all[st.step];
    let h = '<p class="gg-f-progress">' + (st.step + 1) + ' / ' + all.length + '</p>';
    if (step === 'start') {
      h += label(st.mode === 'inv' ? 'notes' : 'desc') + '<input class="gg-f-input" data-input="desc" value="' + esc(st.desc) + '">';
      h += label('date') + '<input class="gg-f-input" type="date" data-input="date" value="' + esc(st.date) + '">';
      // Editing keeps the entry in its own sheet: a saving can't turn into a trade
      const kinds = st.edit ? (st.kind === 'saving' ? ['saving'] : ['income', 'expense']) : st.mode === 'inv' ? ['investment', 'saving'] : ['income', 'expense'];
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
    // Editing: everything is already chosen, so each step can move on without picking again
    else if (st.edit) h += '<button type="button" class="gg-btn gg-f-save" data-act="next"' + (stepDone(step) ? '' : ' disabled') + '>' + esc(t('next')) + '</button>';
    return h;
  }
  function render() {
    if (!sheetEl) return;
    sheetEl.querySelector('.gg-f-title').textContent = t(st.edit ? 'titleEdit' : st.mode === 'inv' ? 'titleInv' : 'title');
    sheetEl.querySelector('.gg-f-close').setAttribute('aria-label', t('close'));
    sheetEl.querySelector('.gg-f-back').hidden = !lists || st.loading || st.step === 0;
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

  function openSheet() {
    sheetEl = document.createElement('div');
    sheetEl.className = 'gg-sheet-bg';
    sheetEl.innerHTML = '<div class="gg-sheet" role="dialog" aria-modal="true" aria-labelledby="gg-f-title"><div class="gg-f-head"><button type="button" class="gg-f-back" data-act="back" aria-label="Back" hidden>‹</button><h2 class="gg-f-title" id="gg-f-title"></h2><button type="button" class="gg-f-close" data-act="close">✕</button></div><div class="gg-f-body"></div></div>';
    root().appendChild(sheetEl);
    document.documentElement.classList.add('gg-sheet-open');
    lockPage();
    render();
  }

  /* --- iPhone: keep the page still behind the sheet, and the sheet above the keyboard ---
     overflow: hidden doesn't stop iOS from scrolling the page, so the body is pinned in place
     (position: fixed, shifted up by the scroll) and put back where it was on close. */
  let locked = null;
  function fitToViewport() {
    const vv = window.visualViewport;
    if (!sheetEl || !vv) return;
    // The backdrop covers only what is visible: with the keyboard up, the sheet sits right above it
    sheetEl.style.top = vv.offsetTop + 'px';
    sheetEl.style.height = vv.height + 'px';
    sheetEl.style.bottom = 'auto';
  }
  function lockPage() {
    if (locked) return;
    const b = document.body, y = window.scrollY;
    locked = {y, style: b.getAttribute('style')};
    Object.assign(b.style, {position: 'fixed', top: -y + 'px', left: '0', right: '0', width: '100%'});
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitToViewport);
      window.visualViewport.addEventListener('scroll', fitToViewport);
      fitToViewport();
    }
  }
  function unlockPage() {
    if (!locked) return;
    const b = document.body;
    if (locked.style === null) b.removeAttribute('style'); else b.setAttribute('style', locked.style);
    window.scrollTo(0, locked.y);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', fitToViewport);
      window.visualViewport.removeEventListener('scroll', fitToViewport);
    }
    locked = null;
  }
  const failed = (e) => { st.needScope = !!(e.scope || e.auth); st.error = st.needScope ? t('scope') : t('error') + (e.message || e); };
  async function open() {
    const inv = (document.querySelector('.gg-tab[aria-selected="true"]') || {}).dataset;
    st = fresh(inv && inv.tab === 'inversiones' ? 'inv' : 'fin');
    openSheet();
    try { await loadLists(); } catch (e) { failed(e); }
    render();
  }
  // r: one row of the movimientos set (📋 transactions L:W), as the tables draw it
  async function edit(r) {
    if (sheetEl || !r || r['source'] !== 'log') return;
    st = fresh('fin'); st.edit = {}; st.loading = true;
    openSheet();
    const mine = st;
    try {
      await loadLists();
      const found = await findLogRow(r);
      if (st !== mine) return;                       // closed while reading
      st.loading = false;
      if (!found) { st.error = t('notFound'); st.edit = null; st.needScope = false; render(); return; }
      const v = found.values;
      const saving = text(v[3]) !== 'income' && lists.saving.some((c) => c.name === text(v[4]));
      Object.assign(st, {
        mode: saving ? 'inv' : 'fin', kind: text(v[3]) === 'income' ? 'income' : saving ? 'saving' : 'expense',
        date: isoOf(v[0]), desc: text(v[1]), amount: typed(Math.abs(Number(v[2]))), category: text(v[4]) || null,
        payment: text(v[5]) || null, currency: text(v[7]) || 'ARS', fx: typeof v[9] === 'number' ? typed(v[9]) : '',
        edit: {row: found.row, values: v}
      });
    } catch (e) { if (st !== mine) return; st.loading = false; st.edit = null; failed(e); }
    render();
  }
  function close() {
    if (sheetEl) sheetEl.remove();
    sheetEl = null; st = null;
    document.documentElement.classList.remove('gg-sheet-open');
    unlockPage();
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
      } else if (st.edit) {
        // Save over the same row, only if it still holds what the form was filled from
        const row = st.edit.row, was = st.edit.values;
        const now = (await readLog("'" + TX + "'!B" + row + ':K' + row))[0] || [];
        if (snapshot(now) !== snapshot(was)) throw new Error(t('changed'));
        const amount = parseAmount(st.amount) * (st.kind === 'income' ? 1 : -1);
        const type = st.kind === 'income' ? 'income' : 'expense';
        const payment = st.kind === 'expense' ? st.payment : 'transfer';
        const cat = (lists[st.kind] || []).find((c) => c.name === st.category) || {};
        // K: the frozen rate when in USD; cleared if it was USD and isn't any more; otherwise left alone
        const extra = st.currency === 'USD' ? {10: (await fxToFreeze()) || ''} : text(was[7]) === 'USD' ? {10: ''} : {};
        // H (notes) isn't in the form: it keeps what it had
        await writeRow(TX, row, [serial(st.date), st.desc.trim(), amount, type, st.category, payment, was[6] === undefined ? '' : was[6], st.currency], cat.color, extra);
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
      const wasEdit = !!st.edit;
      close();
      toast(t(wasEdit ? 'updated' : 'saved'));
      window.ggApp.cargar();
    } catch (e) {
      st.busy = false;
      failed(e);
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
      // The pencil on a row of "Latest transactions" (Volt and Dusk draw it; the row rides on the button)
      const pen = ev.target.closest('[data-edit-entry]');
      if (pen && !sheetEl) { edit(pen.ggRow); return; }
      if (!sheetEl) return;
      if (ev.target === sheetEl) { close(); return; }                  // tap outside the sheet
      const b = ev.target.closest('[data-set], [data-act]');
      if (!b || !sheetEl.contains(b)) return;
      if (b.dataset.act === 'close') close();
      else if (b.dataset.act === 'save') save();
      else if (b.dataset.act === 'signin') window.ggApp.entrar();
      else if (b.dataset.act === 'next') { if (stepDone(steps()[st.step])) { st.step = Math.min(st.step + 1, steps().length - 1); st.error = null; render(); } }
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
    '.gg-sheet-bg { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.7); display: flex; align-items: flex-end; justify-content: center; box-sizing: border-box; padding-top: max(12px, env(safe-area-inset-top)); overscroll-behavior: contain; touch-action: none; }',
    // max-height: 100% of the backdrop, which follows the visible area: above the keyboard, under the status bar
    '.gg-sheet { box-sizing: border-box; width: 100%; max-width: 520px; max-height: 100%; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; background: var(--color-panel); color: var(--color-fg); border: 1px solid var(--color-border-2); border-radius: 20px 20px 0 0; padding: 18px 16px calc(20px + env(safe-area-inset-bottom)); }',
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
    '.gg-f-opt[aria-pressed="true"] { border: 2px solid var(--gg-naranja); background: rgba(255,115,0,.12); font-weight: 700; }',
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
    '.gg-pen { appearance: none; display: inline-grid; place-items: center; width: 36px; height: 36px; margin: -10px -6px -10px 0; border: 0; border-radius: 999px; background: transparent; color: var(--color-fg-muted); cursor: pointer; vertical-align: middle; }',
    '.gg-pen:hover, .gg-pen:focus-visible { color: var(--gg-naranja); background: rgba(255,115,0,.12); }',
    '.gg-pen:focus-visible { outline: 2px solid var(--gg-naranja); outline-offset: 1px; }',
    '.dk .gg-pen { color: var(--p-muted); border-radius: 0; }',
    '.dk .gg-pen:hover, .dk .gg-pen:focus-visible { color: var(--p-accent); background: transparent; outline-color: var(--p-accent); }',
    'td.gg-pen-cell { width: 1%; text-align: right; }',
    '.gg-table .gg-pen-cell { text-align: left; padding-right: 0; } .gg-table .gg-pen { margin: -10px 0 -10px -8px; }',
    '.gg-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }',
    '.gg-toast { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 70; background: var(--color-fg); color: var(--color-band); font-weight: 700; padding: 12px 18px; border-radius: 999px; box-shadow: 0 6px 20px rgba(0,0,0,.5); }'
  ].join('');
  document.head.appendChild(css);
  setup();

  // The pencil the tables put on each row they can edit (only rows typed in the log, not trades)
  const PEN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  function pencil(r) {
    if (!r || r['source'] !== 'log') return null;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'gg-pen'; b.dataset.editEntry = '';
    b.ggRow = r;   // the row itself rides on the button, for the click handler above
    b.setAttribute('aria-label', t('edit') + (r['description'] ? ': ' + r['description'] : ''));
    b.title = t('edit');
    b.innerHTML = PEN;
    return b;
  }
  window.ggEntry = {edit, pencil};
})();
