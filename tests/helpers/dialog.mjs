// jsdom has <dialog> but not showModal/close: the part of them the app relies on
export function dialogs(w) {
  const P = w.HTMLDialogElement.prototype;
  P.showModal = function () { if (this.open) throw new w.Error('already open'); this.setAttribute('open', ''); const f = this.querySelector('button:not([hidden]), input'); if (f) f.focus(); };
  P.close = function () { if (!this.open) return; this.removeAttribute('open'); w.setTimeout(() => this.dispatchEvent(new w.Event('close')), 0); };
}
