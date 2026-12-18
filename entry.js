/* New entry: an orange button that opens a form and writes straight into gestor.
   Finances tab  → income or expense, as a row in 📋 transactions.
   Investments tab → a saving (📋 transactions) or a trade (💼 investments).
   Lists (categories, assets) are read from gestor when the form opens, and
   ordered from least used (top) to most used (bottom, nearest the thumb).
   Edit: the pencil on a row of "Latest transactions" opens the same form, filled in from
   that row of the log (📋 transactions B:K), and saves over it.
   Delete: only in that edit form, a bin that asks first and then empties the row (it doesn't remove it:
   rows below would move up, and a retry without signal could then hit another entry). */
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
      qty: 'Quantity', paidIn: 'Paid in', paidUsd: 'Paid in dollars, fee included (US$; for a sale, what you received)', paid: 'Paid in pesos, fee included (ARS; for a sale, what you received)', ccl: 'CCL (pesos per dollar)', fx: 'Exchange rate (optional · blank = Google Finance)', fxTrade: 'Exchange rate (optional · blank = the suggested one)',
      tcSug: 'Suggested', tcMep: 'MEP of {d}', tcCripto: 'crypto dollar of {d}', tcBusca: 'Looking up the rate of that day…',
      tcGoogle: "No snapshot that day or before: today's Google Finance rate will be used.", total: 'In dollars', save: 'Save', saving_: 'Saving…',
      close: 'Close', loading: 'Loading gestor…', saved: 'Saved in gestor ✓', scope: 'The app needs permission to write in gestor. Sign in again to allow it.',
      expired: 'Your session expired. Sign in again: what you typed stays here.', offline: 'No connection. Try again when you have signal.',
      readError: "Couldn't read gestor: ", retry: 'Try again',
      signin: 'Sign in again', error: "Couldn't save: ", noCats: 'No categories found in 📊 dashboard.',
      titleEdit: 'Edit entry', next: 'Next', updated: 'Updated in gestor ✓', edit: 'Edit',
      notFound: "Couldn't find this entry in the log of 📋 transactions (B:I). Refresh the data and try again.",
      changed: 'This row changed in gestor since you opened it, so nothing was saved. Refresh the data and try again.',
      ambiguous: 'There is more than one entry like this in the log and they are not identical, so I can\'t tell which one you tapped. Edit it in gestor.',
      notNumber: 'That is not a number I understand', missing: 'Missing: ', noChanges: 'Nothing to change',
      farDate: 'Check the date: it is more than a year away from today.', oddRate: 'Check it: unusual next to the last exchange rate read.',
      slow: 'Google did not answer in time.', maybe: ' It may have been saved anyway: tap Save again and the app checks before writing.',
      taken: 'another entry took that row at the same time. Tap Save again to use the next one.',
      full: 'the log is full (last row: {n}). Make room in gestor first.',
      landed: 'the first try did get saved, in row {n} of {s}. Close this form and check it there.',
      back: 'Back', cur: 'Currency', stepOf: 'Step {n} of {m}', most: 'most used',
      leaveAsk: 'Discard this entry?', leaveEdit: 'Discard the changes?', leaveNote: 'What you typed has not been saved.', stay: 'Keep editing', leave: 'Discard',
      pay: {},         // gestor's own words are already English
      del: 'Delete', delAsk: 'Delete this entry?', delNote: 'Its row in gestor is left empty.', keep: 'Cancel', deleting: 'Deleting…', deleted: 'Deleted from gestor ✓',
      delError: "Couldn't delete: ", delMaybe: ' It may have been deleted anyway: tap Delete again and the app checks first.',
      delChanged: 'this row changed in gestor since you opened it. Refresh the data and try again.'},
    es: {newFin: '+ Nuevo registro', newInv: '+ Inversión o ahorro', title: 'Nuevo registro', titleInv: 'Inversión o ahorro',
      date: 'Fecha', type: 'Tipo', income: 'Ingreso', expense: 'Gasto', investment: 'Inversión', saving: 'Ahorro',
      category: 'Categoría', amount: 'Monto', payment: 'Medio de pago', paidBy: 'Se cobra por transferencia', savedBy: 'Por transferencia',
      desc: 'Descripción (opcional)', notes: 'Notas (opcional)', side: 'Compra o venta', buy: 'Compra', sell: 'Venta', asset: 'Activo',
      qty: 'Cantidad', paidIn: 'Pagado en', paidUsd: 'Pagado en dólares, con comisión (US$; en una venta, lo que cobraste)', paid: 'Pagado en pesos, con comisión (ARS; en una venta, lo que cobraste)', ccl: 'CCL (pesos por dólar)', fx: 'Tipo de cambio (opcional · vacío = Google Finance)', fxTrade: 'Tipo de cambio (opcional · vacío = el sugerido)',
      tcSug: 'Sugerido', tcMep: 'MEP del {d}', tcCripto: 'dólar cripto del {d}', tcBusca: 'Buscando el tipo de cambio de ese día…',
      tcGoogle: 'No hay foto de ese día ni de antes: se usa el de Google Finance de hoy.', total: 'En dólares', save: 'Guardar', saving_: 'Guardando…',
      close: 'Cerrar', loading: 'Leyendo gestor…', saved: 'Guardado en gestor ✓', scope: 'La app necesita permiso para escribir en gestor. Volvé a iniciar sesión para darlo.',
      expired: 'Se venció la sesión. Volvé a entrar: lo que escribiste queda acá.', offline: 'Sin conexión. Probá de nuevo cuando tengas señal.',
      readError: 'No se pudo leer gestor: ', retry: 'Reintentar',
      signin: 'Iniciar sesión de nuevo', error: 'No se pudo guardar: ', noCats: 'No encontré categorías en 📊 dashboard.',
      titleEdit: 'Editar registro', next: 'Siguiente', updated: 'Actualizado en gestor ✓', edit: 'Editar',
      notFound: 'No encontré este registro en la carga de 📋 transactions (B:I). Actualizá los datos y probá de nuevo.',
      changed: 'Esta fila cambió en gestor desde que la abriste, así que no guardé nada. Actualizá los datos y probá de nuevo.',
      ambiguous: 'Hay más de un registro así en la carga y no son idénticos, así que no sé cuál tocaste. Editalo en gestor.',
      notNumber: 'No entiendo ese número', missing: 'Falta: ', noChanges: 'No había cambios',
      farDate: 'Revisá la fecha: está a más de un año de hoy.', oddRate: 'Revisalo: es raro al lado del último tipo de cambio leído.',
      slow: 'Google no respondió a tiempo.', maybe: ' Puede que igual se haya guardado: tocá Guardar de nuevo y la app lo revisa antes de escribir.',
      taken: 'otra carga ocupó esa fila al mismo tiempo. Tocá Guardar de nuevo para usar la siguiente.',
      full: 'la carga está llena (última fila: {n}). Primero hacé lugar en gestor.',
      landed: 'el primer intento sí se guardó, en la fila {n} de {s}. Cerrá este formulario y revisalo ahí.',
      back: 'Atrás', cur: 'Moneda', stepOf: 'Paso {n} de {m}', most: 'más usado',
      leaveAsk: '¿Descartar este registro?', leaveEdit: '¿Descartar los cambios?', leaveNote: 'Lo que escribiste no se guardó.', stay: 'Seguir editando', leave: 'Descartar',
      // Only what you read: gestor keeps the English value
      pay: {cash: 'Efectivo', transfer: 'Transferencia', 'debit card': 'Tarjeta de débito', 'credit card': 'Tarjeta de crédito'},
      del: 'Borrar', delAsk: '¿Borrar este registro?', delNote: 'Su fila en gestor queda vacía.', keep: 'Cancelar', deleting: 'Borrando…', deleted: 'Borrado de gestor ✓',
      delError: 'No se pudo borrar: ', delMaybe: ' Puede que igual se haya borrado: tocá Borrar de nuevo y la app lo revisa antes.',
      delChanged: 'esta fila cambió en gestor desde que la abriste. Actualizá los datos y probá de nuevo.'}
  };
  const root = () => document.querySelector('.gg');
  const t = (k) => TXT[root() && root().classList.contains('is-es') ? 'es' : 'en'][k];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  // setUTCFullYear, because Date.UTC reads the year 26 as 1926
  const serial = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Math.round((new Date(0).setUTCFullYear(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000); };
  // A date with a time (46096.75) belongs to its day: cut, don't round (index.html's serialAISO does the same)
  const isoOf = (n) => (typeof n === 'number' ? new Date(Date.UTC(1899, 11, 30) + Math.floor(n + 1e-6) * 86400000).toISOString().slice(0, 10) : String(n || '').trim());
  // A number as you'd type it here: "12500,5" (parseAmount reads it back the same)
  const typed = (n) => (typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString('es-AR', {maximumFractionDigits: 10, useGrouping: false}) : '');
  /* The rate a trade paid in dollars freezes when you don't type one: the crypto dollar for a crypto asset (bought in
     Binance), else the MEP, from the snapshot of the trade's day or, if that day has none (or that rate is missing),
     the closest one before it. fotos = [{dia, mep, cripto}] with dia a sheet day number.
     → {valor, fuente: 'cripto' | 'mep', dia} or null when there is no snapshot to use (then Google Finance). */
  function tcSugerido(fotos, dia, cripto) {
    const k = cripto ? 'cripto' : 'mep';
    let best = null;
    (fotos || []).forEach((f) => { if (f.dia <= dia && f[k] > 0 && (!best || f.dia > best.dia)) best = f; });
    return best ? {valor: best[k], fuente: k, dia: best.dia} : null;
  }

  // "12.500,50", "12500.5", "1.500" → number. A dot followed by groups of 3 digits is a thousands separator,
  // unless the number starts with 0 ("0.123") or it's a quantity ("1.234" BTC), where a single dot is decimal.
  function parseAmount(s, isQty) {
    s = String(s || '').replace(/[ $US]/g, '');
    if (!s) return NaN;
    if (/^[0-9]{1,3}(,[0-9]{3}){2,}$/.test(s)) s = s.replace(/,/g, '');        // "1,500,000": can only be thousands
    if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/[.]/g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (s.includes(',')) s = s.replace(/[.]/g, '').replace(',', '.');
    else if (/^[1-9][0-9]{0,2}([.][0-9]{3})+$/.test(s) && !(isQty && /^[0-9]+[.][0-9]+$/.test(s))) s = s.replace(/[.]/g, '');
    return /^[0-9]*[.]?[0-9]+$/.test(s) ? Number(s) : NaN;
  }

  const numOf = (f, field) => parseAmount(f[field], field === 'qty');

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
  // A failure marked "uncertain" (no signal, no answer in time, a 5xx) may still have reached Google.
  const LIMIT = 20000;   // ms per request: room for a slow phone signal, never "Saving…" forever
  const uncertain = (message) => Object.assign(new Error(message), {uncertain: true});
  async function api(path, opts = {}) {
    const token = window.ggApp.token();
    if (!token) throw {auth: true};
    const ctl = new AbortController();
    let timer;
    const late = new Promise((_, no) => { timer = setTimeout(() => { no(uncertain(t('slow'))); ctl.abort(); }, LIMIT); });
    const ask = async () => {
      let r, j;
      try {
        r = await fetch(API + path, Object.assign({}, opts, {signal: ctl.signal, headers: Object.assign({Authorization: 'Bearer ' + token}, opts.body ? {'Content-Type': 'application/json'} : {})}));
      } catch (e) { throw uncertain(e.message || String(e)); }
      // A good answer cut halfway is a failure: read as "empty" it would point to the first row of the log
      try { j = await r.json(); } catch (e) { if (r.ok) throw uncertain(e.message || String(e)); j = {}; }
      if (r.status === 401) throw {auth: true};
      if (r.status === 403) throw {scope: true, message: j.error && j.error.message};
      if (!r.ok) { const m = (j.error && j.error.message) || ('HTTP ' + r.status); throw r.status >= 500 ? uncertain(m) : new Error(m); }
      return j;
    };
    try { return await Promise.race([ask(), late]); } finally { clearTimeout(timer); }
  }
  let lists = null;   // read once, and again after the refresh button
  async function loadLists() {
    if (lists) return lists;
    const q = '?includeGridData=true&ranges=' + encodeURIComponent("'" + DASH + "'!B16:F55") + '&ranges=' + encodeURIComponent("'" + INV + "'!B15:D26") +
      '&fields=' + encodeURIComponent('sheets(properties(sheetId,title),data(rowMetadata(hiddenByUser),rowData(values(formattedValue))))');
    const [grid, all] = await Promise.all([api(q), api('?fields=' + encodeURIComponent('sheets(properties(sheetId,title))'))]);
    const ids = {};
    all.sheets.forEach((s) => { ids[s.properties.title] = s.properties.sheetId; });
    const out = {ids, income: [], expense: [], saving: [], assets: [], cripto: []};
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
        // The asset block of investments, found by its headers: "asset", and "asset class" to tell crypto (Binance) apart
        const cells = rows.map((row) => (row.values || []).map((c) => String((c && c.formattedValue) || '').trim()));
        const head = (cells[0] || []).map((h) => h.toLowerCase()), ia = head.indexOf('asset'), ic = head.indexOf('asset class');
        cells.slice(ia < 0 ? 0 : 1).forEach((v) => {
          const a = v[ia < 0 ? 0 : ia];
          if (!a || a.toLowerCase() === 'total') return;
          out.assets.push(a);
          if (ic >= 0 && /crypto|cripto/i.test(v[ic] || '')) out.cripto.push(a);
        });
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
  const fxToFreeze = async (f) => (numOf(f, 'fx') > 0 ? numOf(f, 'fx') : rateToday());
  // The day's MEP and crypto dollar that the nightly snapshot keeps (📸 portfolio history, columns found by header)
  const HIST = '📸 portfolio history';
  let fotos = null, fotosVal = null;   // the read in flight, and its rows once it arrived; read again after the refresh button
  function loadFotos() {
    if (!fotos) {
      fotos = api('/values/' + encodeURIComponent("'" + HIST + "'!B5:J2000") + '?valueRenderOption=UNFORMATTED_VALUE').then((j) => {
        const rows = j.values || [], head = (rows[0] || []).map((h) => String(h).toLowerCase().trim());
        const id = head.indexOf('date'), im = head.findIndex((h) => h.startsWith('mep')), ic = head.findIndex((h) => h.startsWith('crypto dollar'));
        const n = (v) => (typeof v === 'number' && v > 0 ? v : null);
        fotosVal = id < 0 ? [] : rows.slice(1).filter((r) => typeof r[id] === 'number')
          .map((r) => ({dia: Math.floor(r[id] + 1e-6), mep: im < 0 ? null : n(r[im]), cripto: ic < 0 ? null : n(r[ic])}));
        return fotosVal;
      }).catch(() => { fotos = null; fotosVal = []; return []; });   // unreadable: Google Finance, as before
    }
    return fotos;
  }
  const tcDe = (f) => (fotosVal && realDate(f.date) ? tcSugerido(fotosVal, serial(f.date), !!(lists && lists.cripto.includes(f.asset))) : null);
  // A trade: the rate you typed wins; else the snapshot's (crypto dollar or MEP); else Google Finance
  async function fxTrade(f) {
    if (numOf(f, 'fx') > 0) return numOf(f, 'fx');
    await loadFotos();
    const s = tcDe(f);
    return s ? s.valor : rateToday();
  }
  // First empty row under the last one with anything in it (formulas to the right don't count)
  const LOGS = {[TX]: {first: 5, last: 3000, lastCol: 'I', readTo: 'K'}, [INV]: {first: 32, last: 500, lastCol: 'H', readTo: 'L'}};
  async function nextRow(sheet) {
    const {first, last: end, lastCol} = LOGS[sheet];
    const j = await api('/values/' + encodeURIComponent("'" + sheet + "'!B" + first + ':' + lastCol + end));
    const vals = j.values || [];
    let last = -1;
    vals.forEach((r, i) => { if (r.some((c) => c !== '' && c !== null)) last = i; });
    const row = first + last + 1;
    if (row > end) throw new Error(t('full').replace('{n}', end));   // past the range every entry would land on the same row
    return row;
  }
  /* --- Finding the log row behind a row of "Latest transactions" ---
     The table reads 📋 transactions L:W, a formula that merges and sorts the log, so it doesn't say
     which row of B:I each line came from. We look it up by its content. */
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
  // Tells near-twins apart. Each clue is used only if some row fits it: the table may not carry all of them.
  const CLUES = [
    (r, v) => Number(v[2]) < 0 === Number(text(v[7]) === 'USD' ? r['amount USD'] : r['amount ARS']) < 0,
    (r, v) => (text(v[3]) === 'income') === (text(r['group']).toLowerCase() === 'income'),
    (r, v) => typeof v[9] === 'number' && Math.abs(Number(r['amount ARS']) / Number(r['amount USD']) / v[9] - 1) < 0.005,   // the frozen rate
    (r, v) => text(v[6]) === text(r['notes'])
  ];
  async function findLogRow(r) {
    const {first, last, readTo} = LOGS[TX];
    const vals = await readLog("'" + TX + "'!B" + first + ':' + readTo + last);
    let found = vals.map((values, i) => ({row: first + i, values})).filter((x) => matches(r, x.values));
    CLUES.forEach((clue) => { const fit = found.filter((x) => clue(r, x.values)); if (fit.length) found = fit; });
    if (!found.length) return null;
    // Identical twins: the first one, editing either gives the same result
    return found.every((x) => snapshot(x.values) === snapshot(found[0].values)) ? found[0] : {ambiguous: true};
  }

  const cellOf = (v) => (typeof v === 'number' ? {userEnteredValue: {numberValue: v}} : v ? {userEnteredValue: {stringValue: String(v)}} : {});
  const rgb = (hex) => ({red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255});
  // cells: {column index (A = 0): value}; only those columns are touched, all in one batchUpdate.
  // color: a hex paints B:I, NO_COLOR clears it, nothing leaves it as it is
  const NO_COLOR = 'none';
  async function writeCells(ids, sheet, row, cells, color) {
    const sheetId = ids[sheet];
    const range = (c0, c1) => ({sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: c0, endColumnIndex: c1});
    const runs = [];                                    // neighbouring columns travel together
    Object.keys(cells).map(Number).sort((a, b) => a - b).forEach((c) => {
      const last = runs[runs.length - 1];
      if (last && last.start + last.values.length === c) last.values.push(cells[c]); else runs.push({start: c, values: [cells[c]]});
    });
    const requests = runs.map((x) => ({updateCells: {start: {sheetId, rowIndex: row - 1, columnIndex: x.start}, rows: [{values: x.values.map(cellOf)}], fields: 'userEnteredValue'}}));
    if (1 in cells) requests.push({repeatCell: {range: range(1, 2), cell: {userEnteredFormat: {numberFormat: {type: 'DATE', pattern: 'dd/mm/yyyy'}}}, fields: 'userEnteredFormat.numberFormat'}});
    if (color) requests.push({repeatCell: {range: range(1, 9), cell: color === NO_COLOR ? {} : {userEnteredFormat: {backgroundColorStyle: {rgbColor: rgb(color)}}}, fields: 'userEnteredFormat.backgroundColorStyle'}});
    await api(':batchUpdate', {method: 'POST', body: JSON.stringify({requests})});
  }
  const readRow = async (sheet, row) => (await readLog("'" + sheet + "'!B" + row + ':' + LOGS[sheet].readTo + row))[0] || [];
  // Does the row hold what was sent? (now starts at column B)
  const holds = (now, cells) => Object.keys(cells).every((c) => {
    const v = now[c - 1], sent = cells[c];
    return typeof sent === 'number' ? typeof v === 'number' && Math.abs(v - sent) <= 1e-9 * Math.max(1, Math.abs(sent)) : text(v) === text(sent);
  });

  /* --- The form --- */
  let st = null;          // what has been chosen so far
  let sheetEl = null;
  const fresh = (mode) => ({mode, date: today(), kind: null, category: null, amount: '', currency: 'ARS', payment: null,
    desc: '', side: null, asset: null, qty: '', paid: '', ccl: '', invCur: 'USD', fx: '', busy: false, error: null, needScope: false, step: 0,
    loading: false,
    leaving: false,    // the "Discard this entry?" screen is up
    asking: false,     // the "Delete this entry?" screen is up
    erasing: false,    // a delete was sent: from then on, finding the row empty means it worked
    edit: null,        // {row, values, orig} of the log row being edited; orig = the form as it was filled from it
    noDraft: false,    // an edit that could not be opened: nothing worth keeping
    pending: null});   // {sheet, row, cells, form}: a write that may or may not have reached gestor
  const FIELDS = ['kind', 'date', 'desc', 'category', 'amount', 'currency', 'payment', 'side', 'asset', 'qty', 'paid', 'ccl', 'invCur', 'fx'];
  const fieldsOf = (f) => Object.fromEntries(FIELDS.map((k) => [k, f[k]]));

  // Which fields still keep the entry from being saved, as TXT keys
  const realDate = (d) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d);
  function missing() {
    const out = [], need = (ok, k) => { if (!ok) out.push(k); };
    need(realDate(st.date) || (st.edit && st.edit.orig && st.date && st.date === st.edit.orig.date), 'date');   // a text date in gestor can stay as it is
    need(st.kind, 'type');
    const trade = st.kind === 'investment', usd = (trade ? st.invCur : st.currency) === 'USD';
    if (trade) {
      need(st.side, 'side'); need(st.asset, 'asset'); need(numOf(st, 'qty') > 0, 'qty');
      need(numOf(st, 'paid') > 0, usd ? 'paidUsd' : 'paid');
      if (!usd) need(numOf(st, 'ccl') > 0, 'ccl');
    } else {
      need(st.category, 'category'); need(numOf(st, 'amount') > 0, 'amount');
      if (st.kind === 'expense') need(st.payment, 'payment');
    }
    if (usd && st.fx.trim()) need(numOf(st, 'fx') > 0, 'fx');   // the rate is optional, but if typed it must be a number
    return out;
  }
  const valid = () => !missing().length;
  // Odd values: a warning under the field, never a block
  function lastRate() {
    try {
      const c = JSON.parse(localStorage.getItem('gg-cache')).sets.config;
      const n = c[Object.keys(c).find((k) => k.startsWith('exchange rate'))];
      return n > 0 ? n : null;
    } catch (e) { return null; }
  }
  function warning(k) {
    if (k === 'date') return realDate(st.date) && Math.abs(serial(st.date) - serial(today())) > 366 ? t('farDate') : '';
    const n = numOf(st, k), ref = lastRate();
    return n > 0 && (ref ? n < ref / 2 || n > ref * 2 : n < 100) ? t('oddRate') : '';
  }
  const opt = (field, value, label, extra = '', most = false) => '<button type="button" class="gg-f-opt" data-set="' + field + '" data-value="' + esc(value) + '" aria-pressed="' + (st[field] === value) + '"' + extra + '>' + esc(label) + (most ? '<span class="gg-f-most">' + esc(t('most')) + '</span>' : '') + '</button>';
  // Every field: its label, the input, and the lines under it that explain it (read along with it)
  const LINES = {num: 'gg-f-hint', warn: 'gg-f-hint gg-f-warn'};
  const line = (kind, k) => '<p class="gg-f-note ' + LINES[kind] + '" id="gg-f-' + kind + '-' + k + '" data-' + kind + '="' + k + '"></p>';
  const label = (k, text) => '<label class="gg-f-label" for="gg-f-' + k + '">' + esc(t(text || k)) + '</label>';
  const input = (k, lines = [], attrs = ' inputmode="decimal"', cls = '') => '<input class="gg-f-input' + cls + '" id="gg-f-' + k + '" data-input="' + k + '"' + attrs +
    (lines.length ? ' aria-describedby="' + lines.map((l) => 'gg-f-' + l + '-' + k).join(' ') + '"' : '') + ' value="' + esc(st[k]) + '">';
  const field = (k, text, lines = [], attrs) => label(k, text) + input(k, lines, attrs) + lines.map((l) => line(l, k)).join('');
  // A set of buttons to choose from, named by the text above it
  const group = (k, html, cls = '') => '<p class="gg-f-label" id="gg-f-g-' + k + '">' + esc(t(k)) + '</p><div class="gg-f-opts' + cls + '" role="group" aria-labelledby="gg-f-g-' + k + '">' + html + '</div>';
  const currencies = (f, list) => list.map((c) => '<button class="gg-lang-btn" type="button" data-set="' + f + '" data-value="' + c + '" aria-pressed="' + (st[f] === c) + '">' + c + '</button>').join('');
  // Options from least to most used; the last one is marked when it clearly wins
  function ranked(f, items, counts, extra, key = (x) => x, text = key) {
    const list = leastUsedFirst(items, counts, key), n = (i) => (list[i] === undefined ? 0 : counts[key(list[i])] || 0), last = list.length - 1;
    return list.map((x, i) => opt(f, key(x), text(x), extra, i === last && n(last) > n(last - 1))).join('');
  }

  // The form goes step by step, like a survey: each choice moves on by itself
  function steps() {
    if (st.mode === 'inv') return st.kind === 'saving' ? ['start', 'money'] : ['start', 'side', 'asset', 'trade'];
    return ['start', 'category', 'money'];
  }
  const stepDone = (step) => (step === 'start' ? !!st.date && !!st.kind : step === 'category' ? !!st.category : true);
  function body() {
    if (!lists || st.loading || st.noDraft) {
      const act = st.needScope ? 'signin' : st.noDraft ? 'close' : st.error ? 'retry' : null;
      return '<p class="gg-f-note" role="status" tabindex="-1">' + esc(st.error || t('loading')) + '</p>' +
        (act ? '<button type="button" class="gg-btn gg-f-save" data-act="' + act + '">' + esc(t(act)) + '</button>' : '');
    }
    if (st.leaving) return leaveBody();
    if (st.asking) return askBody();
    const all = steps(), step = all[st.step];
    let h = '<div class="gg-f-segs" aria-hidden="true">' + all.map((_, i) => '<span' + (i <= st.step ? ' class="is-on"' : '') + '></span>').join('') + '</div>' +
      '<p class="gg-f-progress"><span class="gg-sr">' + esc(t('stepOf').replace('{n}', st.step + 1).replace('{m}', all.length)) + '</span><span class="gg-f-count" aria-hidden="true">' + (st.step + 1) + ' / ' + all.length + '</span><span class="gg-f-path">' + esc(path(all)) + '</span></p>';
    if (step === 'start') {
      h += field('desc', st.mode === 'inv' ? 'notes' : 'desc', [], '');
      h += field('date', 'date', ['warn'], ' type="date"');
      // Editing keeps the entry in its own sheet: a saving can't turn into a trade
      const kinds = st.edit ? (st.kind === 'saving' ? ['saving'] : ['income', 'expense']) : st.mode === 'inv' ? ['investment', 'saving'] : ['income', 'expense'];
      h += group('type', kinds.map((k) => opt('kind', k, t(k), ' data-next')).join(''));
    } else if (step === 'category') {
      const cats = lists[st.kind];
      h += cats.length ? group('category', ranked('category', cats, usage('movimientos', 'category'), ' data-next', (c) => c.name)) : '<p class="gg-f-note">' + esc(t('noCats')) + '</p>';
    } else if (step === 'side') {
      h += group('side', opt('side', 'buy', t('buy'), ' data-next') + opt('side', 'sell', t('sell'), ' data-next'));
    } else if (step === 'asset') {
      h += group('asset', ranked('asset', lists.assets, usage('operaciones', 'asset'), ' data-next'), ' is-grid');
    } else if (step === 'trade') {
      h += field('qty', 'qty', ['num']);
      // Investments are in dollars unless you switch to pesos (then the CCL turns it into dollars)
      h += '<p class="gg-f-label" id="gg-f-g-paidIn">' + esc(t('paidIn')) + '</p><div class="gg-lang gg-f-cur" role="group" aria-labelledby="gg-f-g-paidIn">' + currencies('invCur', ['USD', 'ARS']) + '</div>';
      h += field('paid', st.invCur === 'USD' ? 'paidUsd' : 'paid', ['num']);
      // The suggested rate goes under the field, with where it comes from, before you save
      if (st.invCur === 'USD') h += label('fx', 'fxTrade') + input('fx', ['num', 'warn']).replace('aria-describedby="', 'aria-describedby="gg-f-tc ') +
        line('num', 'fx') + line('warn', 'fx') + '<p class="gg-f-note gg-f-hint" id="gg-f-tc" data-tc></p>';
      else h += field('ccl', 'ccl', ['num', 'warn']) + '<p class="gg-f-note" data-total></p>';
    } else if (step === 'money') {
      // Dusk puts the currency beside the amount; Volt, under it
      h += label('amount') + '<div class="gg-f-amt">' + input('amount', ['num'], ' inputmode="decimal" placeholder="0"', ' is-amount') + line('num', 'amount') +
        '<span class="gg-sr" id="gg-f-g-cur">' + esc(t('cur')) + '</span><div class="gg-lang gg-f-cur" role="group" aria-labelledby="gg-f-g-cur">' + currencies('currency', ['ARS', 'USD']) + '</div></div>';
      if (st.currency === 'USD') h += field('fx', 'fx', ['num', 'warn']);
      if (st.kind === 'expense') h += group('payment', ranked('payment', PAYMENTS, usage('movimientos', 'payment method'), '', undefined, (p) => t('pay')[p] || p));
      else h += '<p class="gg-f-note">' + esc(t(st.kind === 'income' ? 'paidBy' : 'savedBy')) + '</p>';
    }
    if (st.error) h += '<p class="gg-f-err" role="alert" tabindex="-1">' + esc(st.error) + '</p>';
    if (st.needScope) h += '<button type="button" class="gg-btn gg-f-save" data-act="signin">' + esc(t('signin')) + '</button>';
    else if (st.step === all.length - 1) h += '<button type="button" class="gg-btn gg-f-save" data-act="save"' + (valid() && !st.busy ? '' : ' disabled') + '>' + esc(t(st.busy ? 'saving_' : 'save')) + '</button><p class="gg-f-note gg-f-hint" role="status" data-missing></p>';
    // Editing: everything is already chosen, so each step can move on without picking again
    else if (st.edit) h += '<button type="button" class="gg-btn gg-f-save" data-act="next"' + (stepDone(step) ? '' : ' disabled') + '>' + esc(t('next')) + '</button>';
    return h;
  }
  // What was chosen in the steps already done: " · expense › food"
  function path(all) {
    const done = (s) => all.indexOf(s) > -1 && all.indexOf(s) < st.step;
    const trade = [done('side') && st.side && t(st.side), done('asset') && st.asset].filter(Boolean);
    const p = (trade.length ? trade : [done('start') && st.kind && t(st.kind), done('category') && st.category]).filter(Boolean);
    return p.length ? ' · ' + p.map((x, i) => (x === st.category || x === st.asset ? x : x.toLowerCase())).join(' › ') : '';
  }
  const leaveBody = () => '<p class="gg-f-note">' + esc(t('leaveNote')) + '</p>' +
    '<button type="button" class="gg-btn gg-f-save is-bad" data-act="leave">' + esc(t('leave')) + '</button>' +
    '<button type="button" class="gg-f-opt gg-f-keep" data-act="stay">' + esc(t('stay')) + '</button>';
  // Is there anything to lose? The type alone isn't: it's one tap
  function dirty() {
    if (st.noDraft || st.loading) return false;
    const was = (st.edit && st.edit.orig) || fresh(st.mode), skip = st.edit ? [] : ['kind'];
    if (!st.edit && st.kind === 'saving' && lists && lists.saving.length === 1) skip.push('category');   // filled by the app
    return FIELDS.some((k) => !skip.includes(k) && text(st[k]) !== text(was[k]));
  }
  // ✕, Escape, a tap outside and Android's back all come here
  function tryClose() {
    if (!st || st.busy) return;
    if (st.leaving) leaving(false); else if (dirty()) leaving(true); else close();
  }
  function leaving(on) { st.leaving = on; render(); if (on) sheetEl.querySelector('[data-act="stay"]').focus(); else if (st.asking) sheetEl.querySelector('[data-act="keep"]').focus(); else focusStep(); }
  // "Delete this entry?": the entry as gestor has it, not what may have been typed over it
  function askBody() {
    const v = st.edit.values, cur = text(v[7]) || 'ARS', n = Number(v[2]);
    const line = (x) => (x ? '<p class="gg-f-note">' + esc(x) + '</p>' : '');
    return '<div class="gg-f-entry"><p class="gg-f-entry-name">' + esc(text(v[1]) || text(v[4])) + '</p>' +
      line([isoOf(v[0]).split('-').reverse().join('/'), text(v[4])].filter(Boolean).join(' · ')) +
      '<p class="gg-f-entry-amount">' + esc((n < 0 ? '−' : '') + (cur === 'USD' ? 'US$ ' : '$ ') + Math.abs(n).toLocaleString('es-AR', {minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2})) + '</p></div>' +
      line(t('delNote')) + (st.error ? '<p class="gg-f-err" role="alert">' + esc(st.error) + '</p>' : '') +
      (st.needScope ? '<button type="button" class="gg-btn gg-f-save" data-act="signin">' + esc(t('signin')) + '</button>'
        : '<button type="button" class="gg-btn gg-f-save is-bad" data-act="erase">' + esc(t(st.busy ? 'deleting' : 'del')) + '</button>') +
      '<button type="button" class="gg-f-opt gg-f-keep" data-act="keep">' + esc(t('keep')) + '</button>';
  }
  function render() {
    if (!sheetEl) return;
    const on = document.activeElement, chosen = sheetEl.contains(on) && on.dataset.set ? on.dataset : null;
    sheetEl.querySelector('.gg-f-title').textContent = t(st.leaving ? (st.edit ? 'leaveEdit' : 'leaveAsk') : st.asking ? 'delAsk' : st.edit || st.noDraft ? 'titleEdit' : st.mode === 'inv' ? 'titleInv' : 'title');
    const x = sheetEl.querySelector('.gg-f-close'), back = sheetEl.querySelector('.gg-f-back');
    x.setAttribute('aria-label', t('close')); x.hidden = st.leaving;
    back.setAttribute('aria-label', t('back')); back.hidden = !lists || st.loading || st.noDraft || st.asking || st.leaving || st.step === 0;
    const bin = sheetEl.querySelector('.gg-f-del');             // only over an entry that was found in the log
    bin.hidden = !(st.edit && st.edit.values) || st.asking || st.leaving;
    bin.setAttribute('aria-label', t('del')); bin.title = t('del');
    // Saving needs no category choice when gestor has only one saving category
    if (st.kind === 'saving' && lists && lists.saving.length === 1 && !st.category) { st.category = lists.saving[0].name; }
    sheetEl.querySelector('.gg-f-body').innerHTML = body();
    refresh();
    const again = chosen && [...sheetEl.querySelectorAll('[data-set]')].find((b) => b.dataset.set === chosen.set && b.dataset.value === chosen.value);   // drawn again: the focus stays on the option just chosen
    if (again) again.focus({preventScroll: true});
  }
  // Where the focus goes after a step, or after something failed: to the message if there is one, else to the first control
  const touch = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  function focusStep() {
    if (!sheetEl) return;
    const b = sheetEl.querySelector('.gg-f-body');
    const el = st.error ? b.querySelector('.gg-f-err, [role="status"]')
      // The first field is optional: on a phone it would only bring up the keyboard over the form
      : st.step === 0 && touch() ? sheetEl.querySelector('.gg-f-title')
      : b.querySelector('input, button');
    (el || sheetEl.querySelector('.gg-f-title')).focus();
  }
  /* The draft: the whole form in sessionStorage, so it survives going to Google and back. It carries the row
     being edited and the unconfirmed save too: without them, saving again could write the entry twice. */
  const DRAFT = 'gg-borrador';
  function keepDraft() {
    if (!st || st.loading || st.noDraft) return;
    try { sessionStorage.setItem(DRAFT, JSON.stringify(Object.assign({}, st, {busy: false, error: null, needScope: false, asking: false, leaving: false}))); } catch (e) { /* no storage */ }
  }
  function dropDraft() { try { sessionStorage.removeItem(DRAFT); } catch (e) { /* no storage */ } }
  function readDraft() {
    try { const d = JSON.parse(sessionStorage.getItem(DRAFT)); if (d && (d.mode === 'fin' || d.mode === 'inv')) return d; } catch (e) { /* damaged */ }
    dropDraft();
    return null;
  }
  // Light update while typing (re-rendering would steal the keyboard focus)
  function refresh() {
    if (!sheetEl) return;
    keepDraft();
    sheetEl.querySelector('.gg-f-body').inert = st.busy;      // nothing can be changed while it saves
    const b = sheetEl.querySelector('[data-act="save"]');
    if (b) b.disabled = !valid() || st.busy;
    const amt = sheetEl.querySelector('.is-amount');
    if (amt) amt.style.setProperty('--gg-len', Math.max(1, amt.value.length));       // Dusk shrinks a long amount to fit
    const miss = sheetEl.querySelector('[data-missing]'), gaps = missing();
    if (miss) miss.textContent = gaps.length ? t('missing') + gaps.map((k) => t(k).split(/ [(]|,/)[0]).join(', ') : '';
    // What the form understood of each number, so "1,500" can't surprise you
    sheetEl.querySelectorAll('[data-num]').forEach((el) => {
      const k = el.dataset.num, n = numOf(st, k);
      el.textContent = !st[k].trim() ? '' : Number.isFinite(n) ? '= ' + typed(n) : t('notNumber');
    });
    sheetEl.querySelectorAll('[data-warn]').forEach((el) => { el.textContent = warning(el.dataset.warn); });
    const tc = sheetEl.querySelector('[data-tc]');
    if (tc) {
      if (!fotosVal) { tc.textContent = t('tcBusca'); loadFotos().then(() => refresh()); }
      else if (st.fx.trim()) tc.textContent = '';                     // the one you typed wins
      else {
        const s = tcDe(st), dd = s && isoOf(s.dia).split('-');
        tc.textContent = s ? t('tcSug') + ': ' + t(s.fuente === 'cripto' ? 'tcCripto' : 'tcMep').replace('{d}', dd[2] + '/' + dd[1]) + ': ' + s.valor.toLocaleString('es-AR', {maximumFractionDigits: 2}) : t('tcGoogle');
        tc.classList.toggle('gg-f-warn', !s);
      }
    }
    const tot = sheetEl.querySelector('[data-total]');
    if (tot) {
      const a = numOf(st, 'paid'), c = numOf(st, 'ccl');
      tot.textContent = a > 0 && c > 0 ? t('total') + ': US$ ' + (a / c).toFixed(2) : '';
    }
  }

  const BIN = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="m6 7 1 13h10l1-13"/><path d="M10 11v5M14 11v5"/></svg>';
  const CHEVRON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>';
  const CROSS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  let opener = null;      // the button that opened the form: it gets the focus back
  // A <dialog>: showModal() leaves the page behind out of reach for Tab and the screen reader
  function openSheet() {
    opener = document.activeElement;
    sheetEl = document.createElement('dialog');
    sheetEl.className = 'gg-sheet-bg';
    sheetEl.innerHTML = '<div class="gg-sheet"><div class="gg-f-head"><button type="button" class="gg-f-back" data-act="back" hidden>' + CHEVRON + '</button><h2 class="gg-f-title" id="gg-f-title" tabindex="-1"></h2><button type="button" class="gg-f-del" data-act="del" hidden>' + BIN + '</button><button type="button" class="gg-f-close" data-act="close">' + CROSS + '</button></div><div class="gg-f-body"></div></div>';
    sheetEl.setAttribute('aria-labelledby', 'gg-f-title');
    root().appendChild(sheetEl);
    const el = sheetEl;
    el.addEventListener('cancel', (ev) => { ev.preventDefault(); tryClose(); });        // Android's back
    // The browser may close it without asking (a second back in a row): bring it up again if there is something to lose
    el.addEventListener('close', () => { if (sheetEl !== el) return; el.showModal(); if (!st.leaving) tryClose(); });
    document.documentElement.classList.add('gg-sheet-open');
    lockPage();
    el.showModal();
    render();
  }

  /* --- iPhone: keep the page still behind the sheet, and the sheet above the keyboard ---
     overflow: hidden doesn't stop iOS from scrolling the page, so the body is pinned in place
     (position: fixed, shifted up by the scroll) and put back where it was on close. */
  let locked = null;
  // The backdrop always covers the whole screen, so nothing of the page shows around the sheet or
  // behind the see-through bar of the keyboard. With the keyboard up, the sheet keeps its bottom
  // edge at the bottom of the screen and pads its content up above the keyboard (--gg-kb).
  // iOS 26 standalone reports a visualViewport shorter than the screen even with no keyboard
  // (about the status bar's height), so a small difference is not taken for a keyboard.
  const KB_MIN = 120;
  function fitToViewport() {
    const vv = window.visualViewport;
    if (!sheetEl || !vv) return;
    const full = window.innerHeight, kb = full - vv.height;
    if (kb < KB_MIN) {
      sheetEl.style.removeProperty('top'); sheetEl.style.removeProperty('height'); sheetEl.style.removeProperty('bottom');
      sheetEl.style.removeProperty('--gg-kb'); sheetEl.classList.remove('is-kb');
      return;
    }
    // iOS may pan the visible area down when it focuses a field: follow it, at full height
    sheetEl.style.top = vv.offsetTop + 'px';
    sheetEl.style.height = full + 'px';
    sheetEl.style.bottom = 'auto';
    sheetEl.style.setProperty('--gg-kb', kb + 'px');
    sheetEl.classList.add('is-kb');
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
  const failed = (e, what = 'error') => { st.needScope = !!(e.scope || e.auth); st.error = e.auth ? t('expired') : e.scope ? t('scope') : t(what) + (e.message || e); };
  async function open() {
    if (sheetEl) return;
    const inv = (document.querySelector('.gg-tab[aria-selected="true"]') || {}).dataset;
    st = fresh(inv && inv.tab === 'inversiones' ? 'inv' : 'fin');
    await start();
  }
  async function start() {
    if (!sheetEl) openSheet(); else render();
    const mine = st;
    try { await loadLists(); } catch (e) { if (st !== mine) return; failed(e, 'readError'); }
    if (st === mine) { render(); focusStep(); }          // unless it was closed while reading
  }
  // Opens the form as it was left when the session ended or the page reloaded
  async function recover() {
    if (sheetEl) return;
    const d = readDraft();
    if (!d) return;
    st = Object.assign(fresh(d.mode), d);
    await start();
  }
  async function signIn() {
    const mine = st;
    if (await window.ggApp.entrar() === false && st === mine) { st.error = t('offline'); render(); focusStep(); }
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
      if (!found || found.ambiguous) { st.error = t(found ? 'ambiguous' : 'notFound'); st.edit = null; st.noDraft = true; st.needScope = false; render(); focusStep(); return; }
      const v = found.values;
      const saving = text(v[3]) !== 'income' && lists.saving.some((c) => c.name === text(v[4]));
      Object.assign(st, {
        mode: saving ? 'inv' : 'fin', kind: text(v[3]) === 'income' ? 'income' : saving ? 'saving' : 'expense',
        date: isoOf(v[0]), desc: text(v[1]), amount: typed(Math.abs(Number(v[2]))), category: text(v[4]) || null,
        payment: text(v[5]) || null, currency: text(v[7]).toUpperCase() || 'ARS', fx: typeof v[9] === 'number' ? typed(v[9]) : '',
        edit: {row: found.row, values: v}
      });
      st.edit.orig = fieldsOf(st);
    } catch (e) { if (st !== mine) return; st.loading = false; st.edit = null; st.noDraft = true; failed(e, 'readError'); }
    render(); focusStep();
  }
  function close() {
    const el = sheetEl, from = opener;
    sheetEl = null; st = null; opener = null;
    dropDraft();
    document.documentElement.classList.remove('gg-sheet-open');
    if (el) { el.close(); el.remove(); }
    unlockPage();
    if (el && from && from.isConnected && from !== document.body) from.focus({preventScroll: true});
  }
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'gg-toast'; el.setAttribute('role', 'status'); el.textContent = msg;
    root().appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  // The cells of a new entry. f is the copy of the form taken when Save was tapped.
  async function newCells(f) {
    const notes = f.desc.trim();
    if (f.kind === 'investment') {
      // F = paid and G = CCL; the sheet works out the dollars (I = F ÷ G).
      // Paid in USD: CCL is 1 and L keeps the exchange rate (typed, else the snapshot's, else Google Finance), so the peso figure never moves.
      const usd = f.invCur === 'USD', rate = usd ? await fxTrade(f) : null;
      return Object.assign({1: serial(f.date), 2: f.asset, 3: f.side, 4: numOf(f, 'qty'), 5: numOf(f, 'paid'), 6: usd ? 1 : numOf(f, 'ccl'), 7: notes}, rate ? {11: rate} : {});
    }
    // In USD, K keeps the exchange rate (typed, or Google Finance) so the peso figure never moves
    const rate = f.currency === 'USD' ? await fxToFreeze(f) : null;
    const income = f.kind === 'income';                          // a saving is money leaving the account
    return Object.assign({1: serial(f.date), 2: notes, 3: numOf(f, 'amount') * (income ? 1 : -1), 4: income ? 'income' : 'expense',
      5: f.category, 6: f.kind === 'expense' ? f.payment : 'transfer', 7: '', 8: f.currency}, rate ? {10: rate} : {});
  }
  // Only the cells an edit changes: the rest (formulas, notes, a payment method the form doesn't show) stay as they are
  async function changedCells(f) {
    const {values: was, orig} = f.edit, cells = {};
    const changed = (k) => text(f[k]) !== text(orig[k]);
    const income = f.kind === 'income';
    if (changed('date')) cells[1] = serial(f.date);
    if (changed('desc')) cells[2] = f.desc.trim();
    if (changed('kind') || numOf(f, 'amount') !== numOf(orig, 'amount')) {
      // A refund is a positive expense: it keeps its sign unless the type changes
      const negative = !changed('kind') && Number(was[2]) ? Number(was[2]) < 0 : !income;
      cells[3] = numOf(f, 'amount') * (negative ? -1 : 1);
    }
    if (changed('kind')) cells[4] = income ? 'income' : 'expense';
    if (changed('category')) cells[5] = f.category;
    if (f.kind === 'expense' ? changed('payment') : changed('kind')) cells[6] = f.kind === 'expense' ? f.payment : 'transfer';
    if (changed('currency')) cells[8] = f.currency;
    // K: the frozen rate. Only when you change it or the currency; cleared if it's no longer in USD
    if (f.currency === 'USD' ? changed('currency') || changed('fx') : orig.currency === 'USD') cells[10] = f.currency === 'USD' ? (await fxToFreeze(f)) || '' : '';
    return cells;
  }
  // Writes a row and reads it back: "saved" is only said when gestor holds what was sent
  async function writeAndCheck(form, f, ids, sheet, row, cells, color) {
    let lost = null, now;
    form.pending = {sheet, row, cells, form: fieldsOf(f)};
    keepDraft();                                                                    // before sending: the page may die halfway
    try { await writeCells(ids, sheet, row, cells, color); }
    catch (e) { if (!e.uncertain) { form.pending = null; throw e; } lost = e; }     // refused: surely not written
    try { now = await readRow(sheet, row); }
    catch (e) { throw new Error(((lost || e).message || t('slow')) + t('maybe')); }
    if (holds(now, cells)) return;
    if (f.edit) { if (lost && snapshot(now) === snapshot(f.edit.values)) throw lost; form.pending = null; throw new Error(t('changed')); }
    const own = LOGS[sheet].lastCol.charCodeAt(0) - 65;                             // what you type; formulas to the right don't count
    if (now.slice(0, own).every((v) => text(v) === '')) throw lost || new Error(t('slow'));       // still free: the retry uses this same row
    form.pending = null;
    throw new Error(t('taken'));
  }
  // → whether anything was written
  async function store(form, f, all) {
    const sheet = f.kind === 'investment' ? INV : TX;
    const color = ((all[f.kind] || []).find((c) => c.name === f.category) || {}).color;
    const p = form.pending;
    let mine = null;                     // row of an earlier try that did reach gestor
    if (p) {
      const now = await readRow(p.sheet, p.row);
      if (holds(now, p.cells)) {
        if (JSON.stringify(p.form) === JSON.stringify(fieldsOf(f))) return true;
        if (p.sheet !== sheet) throw new Error(t('landed').replace('{n}', p.row).replace('{s}', p.sheet));
        if (f.edit) f.edit = form.edit = {row: p.row, values: now, orig: p.form}; else mine = p.row;
      }
      form.pending = null;
    }
    if (f.edit) {
      // Save over the same row, only if it still holds what the form was filled from
      const {row, values: was, orig} = f.edit;
      if (snapshot(await readRow(TX, row)) !== snapshot(was)) throw new Error(t('changed'));
      const cells = await changedCells(f);
      if (!Object.keys(cells).length) return false;
      await writeAndCheck(form, f, all.ids, TX, row, cells, f.category === orig.category ? null : color);
      return true;
    }
    const cells = await newCells(f), rateCol = sheet === INV ? 11 : 10;
    if (mine && !(rateCol in cells)) cells[rateCol] = '';        // the earlier try may have left a rate there
    await writeAndCheck(form, f, all.ids, sheet, mine || await nextRow(sheet), cells, color);
    return true;
  }
  async function save() {
    if (!valid() || st.busy) return;
    const form = st, f = Object.assign({}, st), all = lists;     // from here on only the copy counts, not the screen
    form.busy = true; form.error = null; refresh();
    const b = sheetEl.querySelector('[data-act="save"]'); if (b) b.textContent = t('saving_');
    try {
      const wrote = await store(form, f, all);
      close();
      toast(t(!wrote ? 'noChanges' : f.edit ? 'updated' : 'saved'));
      if (wrote) window.ggApp.cargar();
    } catch (e) {
      form.busy = false;
      failed(e);
      render(); focusStep();
    }
  }

  /* --- Deleting: the row stays, empty ---
     B:I and K, never J (the check's formula spills there). The next free row is the one after the last
     entry, so a gap in the middle changes nothing. */
  const BLANK = {1: '', 2: '', 3: '', 4: '', 5: '', 6: '', 7: '', 8: '', 10: ''};
  async function erase(form, ids) {
    const {row, values} = form.edit, p = form.pending;
    const now = await readRow(TX, row);
    if (form.erasing && holds(now, BLANK)) return;                // an earlier try did reach gestor
    const saved = [...values];                                    // the same row after an edit whose answer was lost
    if (p) Object.keys(p.cells).forEach((c) => { saved[c - 1] = p.cells[c]; });
    if (![values, saved].some((v) => snapshot(v) === snapshot(now))) throw new Error(t('delChanged'));
    let lost = null, after;
    form.erasing = true;
    keepDraft();
    try { await writeCells(ids, TX, row, BLANK, NO_COLOR); }
    catch (e) { if (!e.uncertain) { form.erasing = false; throw e; } lost = e; }   // refused: surely not deleted
    try { after = await readRow(TX, row); }
    catch (e) { throw new Error(((lost || e).message || t('slow')) + t('delMaybe')); }
    if (!holds(after, BLANK)) throw lost || new Error(t('delChanged'));
  }
  async function remove() {
    if (st.busy || !st.asking) return;
    const form = st, all = lists;
    form.busy = true; form.error = null; render();
    try {
      await erase(form, all.ids);
      close();
      toast(t('deleted'));
      window.ggApp.cargar();
    } catch (e) {
      form.busy = false;
      failed(e, 'delError');
      render(); focusStep();
    }
  }
  function ask(on) {
    st.asking = on; st.error = null; st.needScope = false; render();
    sheetEl.querySelector(on ? '[data-act="keep"]' : '.gg-f-del').focus();   // the tapped button is gone; Cancel is the safe one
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
      if (ev.target.closest('#gg-refresh, [data-refresh]')) { lists = null; fotos = null; fotosVal = null; }   // categories, assets and rates may have changed too
      if (!sheetEl || st.busy) return;                                  // while it saves, nothing closes or changes it
      if (ev.target === sheetEl) { tryClose(); return; }               // tap outside the sheet
      const b = ev.target.closest('[data-set], [data-act]');
      if (!b || !sheetEl.contains(b)) return;
      if (b.dataset.act === 'close') tryClose();
      else if (b.dataset.act === 'stay') leaving(false);
      else if (b.dataset.act === 'leave') close();
      else if (b.dataset.act === 'save') save();
      else if (b.dataset.act === 'del') ask(true);
      else if (b.dataset.act === 'keep') ask(false);
      else if (b.dataset.act === 'erase') remove();
      else if (b.dataset.act === 'signin') signIn();
      else if (b.dataset.act === 'retry') { st.error = null; start(); }
      else if (b.dataset.act === 'next') { if (stepDone(steps()[st.step])) { st.step = Math.min(st.step + 1, steps().length - 1); st.error = null; render(); focusStep(); } }
      else if (b.dataset.act === 'back') { st.step = Math.max(0, st.step - 1); st.error = null; render(); focusStep(); }
      else {
        const f = b.dataset.set;
        st[f] = b.dataset.value;
        if (f === 'kind') { st.category = null; st.payment = null; st.side = null; st.asset = null; }
        st.error = null;
        if (b.hasAttribute('data-next')) st.step = Math.min(st.step + 1, steps().length - 1);
        render();
        if (b.hasAttribute('data-next')) focusStep();      // on the amount step this opens the keyboard right away
      }
    });
    r.addEventListener('input', (ev) => {
      const f = ev.target.dataset && ev.target.dataset.input;
      if (!sheetEl || !f || st.busy) return;
      st[f] = ev.target.value;
      refresh();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && sheetEl) { ev.preventDefault(); tryClose(); } });
  }

  const css = document.createElement('style');
  css.textContent = [
    '.gg-fab { position: fixed; right: 16px; bottom: calc(16px + env(safe-area-inset-bottom)); z-index: 50; appearance: none; border: 0; border-radius: 999px; background: var(--gg-naranja); color: var(--gg-on-naranja); font: inherit; font-size: 15px; font-weight: 700; padding: 14px 20px; box-shadow: 0 6px 20px rgba(0,0,0,.5); cursor: pointer; }',
    '.gg.is-out .gg-fab, .gg-sheet-open .gg-fab { display: none; }',
    '.gg-sheet-bg { position: fixed; inset: 0; z-index: 60; background: rgba(0,0,0,.7); display: flex; align-items: flex-end; justify-content: center; box-sizing: border-box; margin: 0; border: 0; padding: max(12px, env(safe-area-inset-top)) 0 0; width: 100%; max-width: none; height: 100%; max-height: none; overflow: hidden; color: inherit; overscroll-behavior: contain; touch-action: none; }',
    // max-height: 100% of the backdrop, which follows the visible area: above the keyboard, under the status bar
    '.gg-sheet { box-sizing: border-box; width: 100%; max-width: 520px; max-height: 100%; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; background: var(--color-panel); color: var(--color-fg); border: 1px solid var(--color-border-2); border-radius: 20px 20px 0 0; padding: 18px 16px calc(20px + env(safe-area-inset-bottom)); }',
    '@media (min-width: 700px) { .gg-sheet-bg { align-items: center; } .gg-sheet { border-radius: 20px; } }',
    '.gg-sheet-bg::backdrop { background: none; }',
    // keyboard up: the sheet reaches under it, its content stops above it, and a focused field scrolls into the part left in sight
    '.gg-sheet-bg.is-kb .gg-sheet { padding-bottom: calc(20px + var(--gg-kb)); scroll-padding-bottom: calc(20px + var(--gg-kb)); }',
    '.gg-f-head { display: flex; align-items: center; gap: 10px; }',
    '.gg-f-title:focus, .gg-f-err:focus, .gg-f-note:focus { outline: none; } .gg-f-title { flex: 1; margin: 0; font-size: 19px; font-weight: 700; }',
    '.gg-f-back, .gg-f-close { appearance: none; display: grid; place-items: center; flex: none; padding: 0; border: 0; background: var(--color-sunk); color: var(--color-fg); width: 44px; height: 44px; border-radius: 999px; cursor: pointer; } .gg-f-back[hidden], .gg-f-close[hidden] { display: none; }',
    '.gg-f-progress { margin: 10px 0 0; font-size: 13px; font-weight: 700; color: var(--gg-naranja); }',
    '.gg-f-segs, .gg-f-path, .gg-f-most { display: none; }',     // only Dusk shows them (index.html)
    '.gg-f-del { appearance: none; display: grid; place-items: center; padding: 0; border: 0; background: var(--color-sunk); color: var(--color-bad); width: 44px; height: 44px; border-radius: 999px; cursor: pointer; } .gg-f-del[hidden] { display: none; }',
    '.gg-f-del:focus-visible, .gg-f-back:focus-visible, .gg-f-close:focus-visible, .gg-f-opt:focus-visible { outline: 2px solid var(--gg-naranja); outline-offset: 1px; }',
    '.gg-f-entry { margin-top: 16px; padding: 14px 16px; border-radius: 14px; background: var(--color-sunk); overflow-wrap: anywhere; }',
    '.gg-f-entry p { margin: 0; } .gg-f-entry .gg-f-note { margin-top: 4px; } .gg-f-entry-name { font-size: 16px; font-weight: 700; }',
    '.gg-f-entry .gg-f-entry-amount { margin-top: 10px; font-size: 24px; font-weight: 700; font-variant-numeric: tabular-nums; }',
    '.gg-btn.gg-f-save.is-bad, .gg-btn.gg-f-save.is-bad:hover { background: var(--color-bad); color: #151413; }',
    '.gg-f-opt.gg-f-keep { display: block; width: 100%; margin-top: 10px; text-align: center; }',
    '.gg-f-label { display: block; margin: 18px 0 8px; font-size: 14px; font-weight: 600; color: var(--color-fg-2); }',
    '.gg-f-opts { display: flex; flex-direction: column; gap: 8px; }',
    '.gg-f-opts.is-grid { display: grid; grid-template-columns: 1fr 1fr; }',
    '.gg-f-opt { appearance: none; text-align: left; background: var(--color-panel); color: var(--color-fg); border: 1px solid var(--color-border-2); border-radius: 14px; padding: 14px 16px; font: inherit; font-size: 16px; cursor: pointer; }',
    '.gg-f-opt[aria-pressed="true"] { border: 2px solid var(--gg-naranja); background: rgba(255,115,0,.12); font-weight: 700; }',
    '.gg-f-input { box-sizing: border-box; width: 100%; background: var(--color-sunk); color: var(--color-fg); border: 1px solid var(--color-border-line); border-radius: 12px; padding: 13px 14px; font: inherit; font-size: 16px; color-scheme: dark; }',
    '.gg-f-input:focus { outline: 2px solid var(--gg-naranja); outline-offset: 1px; } .gg-f-input { caret-color: var(--gg-naranja); }',
    '.gg-f-input.is-amount { font-size: 34px; font-weight: 700; font-stretch: 90%; letter-spacing: -0.02em; }',
    // iOS draws the date at the top of the box: a line as tall as the box puts it in the middle
    '.gg-f-input[type="date"] { -webkit-appearance: none; appearance: none; display: block; min-width: 0; max-width: 100%; height: 50px; padding-top: 0; padding-bottom: 0; line-height: 48px; text-align: left; }',
    '.gg-f-input[type="date"]::-webkit-date-and-time-value { text-align: left; margin: 0; line-height: inherit; }',
    '.gg-f-input[type="date"]::-webkit-datetime-edit { padding: 0; line-height: inherit; }',
    '.gg-f-cur { margin-top: 10px; } .gg-f-label + .gg-f-cur { margin-top: 0; }',
    '.gg-f-cur .gg-lang-btn { position: relative; } .gg-f-cur .gg-lang-btn::after { content: ""; position: absolute; inset: -8px 0; }',     // 44 px to the finger
    '.gg-f-note { margin: 14px 0 0; color: var(--color-fg-muted); font-size: 14px; }',
    '.gg-f-hint { margin-top: 6px; font-size: 13px; } .gg-f-hint:empty { display: none; }',
    '.gg-f-warn { color: var(--gg-naranja); }',
    '.gg-f-err { margin: 14px 0 0; color: var(--color-bad); font-size: 14px; }',
    '.gg-f-save { display: block; width: 100%; margin-top: 22px; }',
    '.gg-f-save:disabled { opacity: .35; cursor: default; }',
    '.gg-pen { appearance: none; display: inline-grid; place-items: center; width: 44px; height: 44px; margin: -14px -10px -14px 0; border: 0; border-radius: 999px; background: transparent; color: var(--color-fg-muted); cursor: pointer; vertical-align: middle; }',
    '.gg-pen:hover, .gg-pen:focus-visible { color: var(--gg-naranja); background: rgba(255,115,0,.12); }',
    '.gg-pen:focus-visible { outline: 2px solid var(--gg-naranja); outline-offset: 1px; }',
    '.dk .gg-pen { color: var(--p-muted); border-radius: 0; }',
    '.dk .gg-pen:hover, .dk .gg-pen:focus-visible { color: var(--p-accent); background: transparent; outline-color: var(--p-accent); }',
    'td.gg-pen-cell { width: 1%; text-align: right; }',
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
  // For the sign-in code: is a form open, bring the draft back, drop it all (sign-out)
  window.ggEntry = {tcSugerido, edit, pencil, abierto: () => !!sheetEl, recuperar: recover, descartar: () => { lists = null; close(); }};
})();
