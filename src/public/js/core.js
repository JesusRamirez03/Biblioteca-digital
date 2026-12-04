/* Utilidades compartidas del panel administrativo (módulo ES, sin dependencias). */

export const csrfToken = () => document.querySelector('meta[name="csrf-token"]')?.content || '';

export function pageData() {
  try { return JSON.parse(document.querySelector('#page-data')?.textContent || '{}'); } catch { return {}; }
}
export const can = (permission) => !permission || (pageData().permissions || []).includes(permission);

/* ---------- DOM seguro: nunca se inserta HTML, solo nodos de texto ---------- */
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}
export const clear = (node) => { node.replaceChildren(); return node; };
export const debounce = (fn, ms = 300) => { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); }; };

/* ---------- API ---------- */
export class ApiError extends Error {
  constructor(message, status, fieldErrors = {}) { super(message); this.status = status; this.fieldErrors = fieldErrors; }
}

export async function api(method, url, body) {
  const options = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (method !== 'GET') options.headers['X-CSRF-Token'] = csrfToken();
  if (body !== undefined) { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(body); }
  let response;
  try { response = await fetch(url, options); } catch { throw new ApiError('No se pudo conectar con el servidor.', 0); }
  let payload = null;
  try { payload = await response.json(); } catch { /* respuesta sin JSON */ }
  if (response.status === 401) { window.location.assign('/login'); throw new ApiError('La sesión expiró.', 401); }
  if (!response.ok || !payload || payload.success === false) {
    const fieldErrors = payload?.errors?.fieldErrors || {};
    const first = Object.values(fieldErrors).flat()[0];
    const message = payload?.message || 'No se pudo completar la operación.';
    throw new ApiError(first && payload?.errors ? `${message} ${first}` : message, response.status, fieldErrors);
  }
  return payload.data;
}
export const apiGet = (url, params) => api('GET', params ? `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams(cleanParams(params))}` : url);
export function cleanParams(params) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined));
}

/* ---------- Mensajes ---------- */
export function toast(message, type = 'success') {
  const stack = document.querySelector('#toast-stack'); if (!stack) return;
  const node = h('div', { class: `toast-item toast-${type}`, role: type === 'danger' ? 'alert' : 'status' }, h('span', { text: message }), h('button', { type: 'button', class: 'toast-close', 'aria-label': 'Cerrar', text: '×', onclick: () => node.remove() }));
  stack.append(node); setTimeout(() => node.remove(), type === 'danger' ? 8000 : 4500);
}
export function showAlert(node, message, type = 'danger') {
  if (!node) return;
  if (!message) { node.className = 'alert d-none'; node.textContent = ''; return; }
  node.className = `alert alert-${type}`; node.textContent = message;
}
// Mensaje que sobrevive a una redirección (p. ej. tras crear un registro).
export const flash = (message, type = 'success') => sessionStorage.setItem('flash', JSON.stringify({ message, type }));
export function showFlash() {
  const raw = sessionStorage.getItem('flash'); if (!raw) return;
  sessionStorage.removeItem('flash');
  try { const { message, type } = JSON.parse(raw); toast(message, type); } catch { /* ignorar */ }
}

/* ---------- Modales (Bootstrap) ---------- */
export function openModal({ title, body, footer, size = '' }) {
  const element = h('div', { class: 'modal fade', tabindex: '-1', 'aria-hidden': 'true' },
    h('div', { class: `modal-dialog modal-dialog-centered ${size}` },
      h('div', { class: 'modal-content' },
        h('div', { class: 'modal-header' }, h('h2', { class: 'modal-title fs-6', text: title }), h('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', 'aria-label': 'Cerrar' })),
        h('div', { class: 'modal-body' }, body), footer ? h('div', { class: 'modal-footer' }, footer) : null)));
  document.body.append(element);
  const instance = new window.bootstrap.Modal(element);
  element.addEventListener('hidden.bs.modal', () => { instance.dispose(); element.remove(); });
  instance.show();
  return { element, hide: () => instance.hide() };
}

export function confirmDialog({ title = 'Confirmar acción', message, confirmLabel = 'Confirmar', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const ok = h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, text: confirmLabel, onclick: () => { answer = true; modal.hide(); } });
    const cancel = h('button', { type: 'button', class: 'btn btn-outline-secondary', 'data-bs-dismiss': 'modal', text: 'Cancelar' });
    const modal = openModal({ title, body: h('p', { class: 'mb-0 preline', text: message }), footer: [cancel, ok] });
    modal.element.addEventListener('hidden.bs.modal', () => resolve(answer));
  });
}

/* ---------- Formato ---------- */
const LOCALE = 'es-MX';
const toDate = (value) => { if (!value) return null; const d = new Date(value); return Number.isNaN(d.getTime()) ? null : d; };
export const fmtDate = (v) => { const d = toDate(v); return d ? new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' }).format(d) : '—'; };
export const fmtDateTime = (v) => { const d = toDate(v); return d ? new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(d) : '—'; };
export const fmtMoney = (v) => (v === null || v === undefined || v === '') ? '—' : new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'MXN' }).format(Number(v));
export const fmtNumber = (v) => (v === null || v === undefined || v === '') ? '—' : Number(v).toLocaleString(LOCALE);
/** Valor YYYY-MM-DD en hora local, para <input type="date">. */
export const toInputDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export const LABELS = {
  active: 'Activo', inactive: 'Inactivo', blocked: 'Bloqueado', locked: 'Bloqueada', available: 'Disponible', on_loan: 'Prestado', damaged: 'Dañado', lost: 'Perdido', maintenance: 'En mantenimiento',
  partially_returned: 'Devuelto parcial', returned: 'Devuelto', cancelled: 'Cancelado', overdue: 'Vencido', pending: 'Pendiente', partially_paid: 'Pago parcial', paid: 'Pagada', waived: 'Condonada', good: 'Buen estado',
  cash: 'Efectivo', card: 'Tarjeta', bank_transfer: 'Transferencia', other: 'Otro', web: 'Web', api: 'API', ai: 'Asistente IA', system: 'Sistema',
  registered: 'Alta', loaned: 'Préstamo', sent_to_maintenance: 'A mantenimiento', marked_damaged: 'Marcado dañado', marked_lost: 'Marcado perdido', repaired: 'Reparado', status_adjustment: 'Cambio de estado'
};
export function statusPill(value) {
  if (value === null || value === undefined || value === '') return document.createTextNode('—');
  const key = String(value);
  return h('span', { class: `status-pill status-${key.toLowerCase().replace(/[^a-z0-9_-]/g, '')}`, text: LABELS[key] || key });
}

/** Sustituye {clave} por valores del registro. Con `encode`, para usar en URLs. */
export function tpl(template, record, encode = false) {
  return String(template ?? '').replace(/\{([\w.]+)\}/g, (_, key) => {
    const value = key.split('.').reduce((v, k) => (v == null ? undefined : v[k]), record);
    const text = value === null || value === undefined ? '' : String(value);
    return encode ? encodeURIComponent(text) : text;
  });
}
export const snake = (name) => name.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

/* ---------- Selector con búsqueda remota (simple o múltiple) ---------- */
export function createPicker({ endpoint, label, multiple = false, placeholder = 'Buscar…', initial = [], onChange, id, disabled = false }) {
  let selected = [...initial];
  const root = h('div', { class: 'picker' });
  const chips = h('div', { class: 'picker-chips' });
  const input = h('input', { type: 'text', class: 'form-control', placeholder, autocomplete: 'off', id, 'aria-autocomplete': 'list' });
  const list = h('ul', { class: 'picker-list d-none', role: 'listbox' });
  if (disabled) input.disabled = true;
  root.append(chips, input, list);

  const fire = () => { renderChips(); onChange?.(getValue(), selected); };
  const getValue = () => multiple ? selected.map((s) => s.id) : (selected[0]?.id ?? null);
  function renderChips() {
    clear(chips);
    selected.forEach((item) => chips.append(h('span', { class: 'picker-chip' }, item.label, disabled ? null : h('button', { type: 'button', 'aria-label': `Quitar ${item.label}`, text: '×', onclick: () => { selected = selected.filter((s) => s.id !== item.id); fire(); } }))));
    input.classList.toggle('d-none', !multiple && selected.length > 0);
  }
  function close() { list.classList.add('d-none'); clear(list); }
  async function search(term) {
    try {
      const data = await apiGet(endpoint, term ? { search: term } : {});
      const items = (data.items || []).filter((it) => !selected.some((s) => s.id === it.id));
      clear(list);
      if (!items.length) list.append(h('li', { class: 'picker-empty', text: 'Sin resultados' }));
      items.forEach((it) => list.append(h('li', { role: 'option', tabindex: '-1', onmousedown: (e) => { e.preventDefault(); choose(it); }, text: tpl(label, it) })));
      list.classList.remove('d-none');
    } catch (error) { clear(list); list.append(h('li', { class: 'picker-empty', text: error.message })); list.classList.remove('d-none'); }
  }
  function choose(it) {
    const item = { id: it.id, label: tpl(label, it), data: it };
    selected = multiple ? [...selected, item] : [item];
    input.value = ''; close(); fire();
  }
  input.addEventListener('input', debounce(() => search(input.value.trim()), 250));
  input.addEventListener('focus', () => search(input.value.trim()));
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  renderChips();
  return {
    element: root, input, getValue,
    getItems: () => selected,
    setItems: (items) => { selected = [...items]; fire(); },
    clearAll: () => { selected = []; fire(); }
  };
}
