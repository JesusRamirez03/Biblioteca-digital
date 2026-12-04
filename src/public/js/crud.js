import { api, apiGet, can, clear, cleanParams, confirmDialog, createPicker, debounce, fmtDate, fmtDateTime, fmtMoney, fmtNumber, flash, h, openModal, pageData, showAlert, statusPill, toast, tpl } from './core.js';
import { applyServerErrors, buildFields, readValues, setError, validate } from './forms.js';

const data = pageData();
const config = data.module;
const query = new URLSearchParams(window.location.search);

/* =========================== Celdas y valores =========================== */
function rawValue(record, column) {
  if (column.join) return column.join.map((k) => record[k]).filter(Boolean).join(' ');
  return record[column.key];
}

export function renderValue(type, value, record, column = {}) {
  const empty = value === null || value === undefined || value === '';
  switch (type) {
    case 'status': {
      const effective = column.overdueKey && Number(record[column.overdueKey]) > 0 && String(value) === 'active' ? 'overdue' : value;
      return statusPill(effective);
    }
    case 'boolean': return statusPill(Number(value) === 1 || value === true ? 'active' : 'inactive');
    case 'date': return document.createTextNode(fmtDate(value));
    case 'datetime': return document.createTextNode(fmtDateTime(value));
    case 'money': return document.createTextNode(fmtMoney(value));
    case 'number': return document.createTextNode(fmtNumber(value));
    case 'ratio': return document.createTextNode(`${fmtNumber(value)} / ${fmtNumber(record[column.total])}`);
    case 'cover': return value ? h('img', { class: 'cover-thumb', src: value, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'cover-thumb cover-empty', 'aria-hidden': 'true', text: '▤' });
    case 'truncate': return empty ? document.createTextNode('—') : h('span', { class: 'cell-truncate', title: String(value), text: String(value) });
    default: return document.createTextNode(empty ? '—' : String(value));
  }
}

export function renderCell(column, record) {
  const content = renderValue(column.type, rawValue(record, column), record, column);
  const td = h('td', { dataset: { label: column.label } });
  if (column.href && rawValue(record, column) !== null && rawValue(record, column) !== undefined && !(column.key === 'fine_amount' && !record.fine_id)) {
    td.append(h('a', { class: 'table-link', href: tpl(column.href, record, true) }, content));
  } else td.append(content);
  return td;
}

/* =========================== Acciones =========================== */
export function actionVisible(action, record) {
  if (!can(action.permission)) return false;
  if (!action.when) return true;
  const value = record[action.when.field];
  return action.when.in.some((candidate) => candidate === value || String(candidate) === String(value));
}

export function actionButton(action, record, onDone, size = 'sm') {
  const classes = `btn btn-${size} ${action.danger ? 'btn-outline-danger' : action.primary ? 'btn-primary' : 'btn-outline-secondary'}`;
  if (action.kind === 'link') return h('a', { class: classes, href: tpl(action.href, record, true), text: action.label });
  return h('button', { type: 'button', class: classes, text: action.label, onclick: (event) => runAction(action, record, onDone, event.currentTarget) });
}

async function finish(action, response, onDone) {
  if (action.redirect && action.redirect !== 'reload') { flash('Operación realizada correctamente.'); window.location.assign(action.redirect); return; }
  toast('Operación realizada correctamente.'); await onDone?.(response);
}

export async function runAction(action, record, onDone, button) {
  if (action.kind === 'request') {
    if (action.confirm && !(await confirmDialog({ title: action.label, message: action.confirm, confirmLabel: action.label, danger: Boolean(action.danger) }))) return;
    if (button) button.disabled = true;
    try { await finish(action, await api(action.method, tpl(action.url, record, true), action.body), onDone); }
    catch (error) { toast(error.message, 'danger'); }
    finally { if (button) button.disabled = false; }
    return;
  }
  if (action.kind === 'form') openFormAction(action, record, onDone);
}

function openFormAction(action, record, onDone) {
  const form = h('form', { class: 'row g-3', novalidate: true });
  const alert = h('div', { class: 'alert alert-danger d-none', role: 'alert' });
  const controls = buildFields(form, action.fields, { record, mode: 'action', idPrefix: `m${Date.now()}` });
  const submit = h('button', { type: 'submit', class: `btn ${action.danger ? 'btn-danger' : 'btn-primary'}`, form: 'action-form' }, h('span', { text: action.submitLabel || action.label }));
  form.id = 'action-form';
  const modal = openModal({ title: action.title || action.label, body: [alert, form], footer: [h('button', { type: 'button', class: 'btn btn-outline-secondary', 'data-bs-dismiss': 'modal', text: 'Cancelar' }), submit] });
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); showAlert(alert, '');
    if (!validate(controls)) return;
    const body = { ...readValues(controls) };
    for (const [key, template] of Object.entries(action.extraBody || {})) { const text = tpl(template, record); body[key] = /^\d+$/.test(text) ? Number(text) : text; }
    submit.disabled = true;
    try { const response = await api(action.method, tpl(action.url, record, true), body); modal.hide(); await finish(action, response, onDone); }
    catch (error) { if (!applyServerErrors(controls, error.fieldErrors)) showAlert(alert, error.message); else showAlert(alert, error.message); submit.disabled = false; }
  });
}

/* =========================== Paginación =========================== */
export function renderPagination(list, pagination, goTo) {
  clear(list);
  const { page, pages } = pagination;
  if (pages <= 1) return;
  const item = (label, target, { disabled = false, active = false } = {}) => list.append(h('li', { class: `page-item ${disabled ? 'disabled' : ''} ${active ? 'active' : ''}` }, h('button', { type: 'button', class: 'page-link', disabled, 'aria-label': typeof label === 'number' ? `Página ${label}` : label, 'aria-current': active ? 'page' : undefined, text: typeof label === 'number' ? String(label) : (label === 'Anterior' ? '‹' : '›'), onclick: () => goTo(target) })));
  item('Anterior', page - 1, { disabled: page <= 1 });
  const start = Math.max(1, Math.min(page - 2, pages - 4)); const end = Math.min(pages, start + 4);
  for (let p = start; p <= end; p += 1) item(p, p, { active: p === page });
  item('Siguiente', page + 1, { disabled: page >= pages });
}

/* =========================== LISTADO =========================== */
async function initList() {
  const body = document.querySelector('#list-body');
  const state = document.querySelector('#list-state');
  const summary = document.querySelector('#list-summary');
  const pagination = document.querySelector('#pagination');
  const sizeSelect = document.querySelector('#page-size');
  const searchInput = document.querySelector('#filter-search');
  const filterFields = document.querySelector('#filter-fields');
  const clearButton = document.querySelector('#filter-clear');
  const colSpan = config.columns.length + 1;

  const filters = {}; // nombre -> () => valor
  const pickers = {};
  const params = { page: Number(query.get('page')) || 1, limit: Number(query.get('limit')) || config.pageSize || 10, search: query.get('search') || '' };
  config.filters.forEach((f) => { params[f.name] = query.get(f.name) || ''; });
  searchInput.value = params.search;
  sizeSelect.value = String(params.limit);
  if (![...sizeSelect.options].some((o) => o.value === sizeSelect.value)) sizeSelect.append(h('option', { value: String(params.limit), text: `${params.limit} por página` })), (sizeSelect.value = String(params.limit));

  for (const filter of config.filters) {
    const wrap = h('div', { class: 'filter-item' }, h('label', { class: 'visually-hidden', for: `flt-${filter.name}`, text: filter.label }));
    if (filter.type === 'lookup') {
      const initial = params[filter.name];
      const picker = createPicker({ endpoint: filter.lookup.endpoint, label: filter.lookup.label, placeholder: filter.label, id: `flt-${filter.name}`, onChange: (value) => { params[filter.name] = value ?? ''; reload(1); } });
      if (initial) apiGet(filter.lookup.endpoint, { id: initial }).then((r) => { const it = (r.items || [])[0]; if (it) picker.setItems([{ id: it.id, label: tpl(filter.lookup.label, it), data: it }]); }).catch(() => { });
      pickers[filter.name] = picker; wrap.append(picker.element);
    } else if (filter.type === 'date') {
      const input = h('input', { type: 'date', class: 'form-control', id: `flt-${filter.name}`, title: filter.label, 'aria-label': filter.label, value: params[filter.name] });
      wrap.classList.add('filter-date'); wrap.append(h('span', { class: 'filter-caption', text: filter.label }), input);
      input.addEventListener('change', () => { params[filter.name] = input.value; reload(1); });
      filters[filter.name] = (value) => { input.value = value; };
    } else {
      const select = h('select', { class: 'form-select', id: `flt-${filter.name}`, 'aria-label': filter.label }, h('option', { value: '', text: filter.label }));
      (filter.options || []).forEach((o) => select.append(h('option', { value: o.value, text: o.label })));
      select.value = params[filter.name];
      select.addEventListener('change', () => { params[filter.name] = select.value; reload(1); });
      filters[filter.name] = (value) => { select.value = value; };
      if (filter.source) loadSource(select, filter, params[filter.name]);
      wrap.append(select);
    }
    filterFields.append(wrap);
  }

  let requestId = 0;
  function syncUrl() {
    const url = new URLSearchParams(cleanParams({ ...params, limit: params.limit === (config.pageSize || 10) ? '' : params.limit, page: params.page === 1 ? '' : params.page }));
    history.replaceState(null, '', `${window.location.pathname}${url.toString() ? `?${url}` : ''}`);
    const active = config.filters.some((f) => params[f.name]) || params.search;
    clearButton.classList.toggle('d-none', !active);
  }

  async function reload(page = params.page) {
    params.page = page; syncUrl();
    const current = ++requestId;
    clear(state); state.classList.add('d-none');
    clear(body).append(h('tr', {}, h('td', { colSpan, class: 'table-loading' }, h('span', { class: 'spinner-border spinner-border-sm', 'aria-hidden': 'true' }), ' Cargando…')));
    try {
      const result = await apiGet(config.endpoint, params);
      if (current !== requestId) return;
      const items = result.items || [];
      const info = result.pagination || { page: 1, pages: 1, total: items.length, limit: params.limit };
      clear(body);
      if (!items.length) {
        const filtered = config.filters.some((f) => params[f.name]) || params.search;
        showState(filtered ? 'Sin resultados' : config.emptyTitle, filtered ? 'Prueba con otros términos o limpia los filtros.' : config.emptyText, filtered);
        summary.textContent = '0 registros'; clear(pagination); return;
      }
      state.classList.add('d-none');
      items.forEach((record) => body.append(renderRow(record)));
      const from = info.offset + 1; const to = info.offset + items.length;
      summary.textContent = `Mostrando ${from}–${to} de ${fmtNumber(info.total)}`;
      renderPagination(pagination, info, (p) => { reload(p); document.querySelector('#list-root').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    } catch (error) {
      if (current !== requestId) return;
      clear(body); summary.textContent = '';
      clear(pagination);
      clear(state).append(h('div', { class: 'state-box state-error' }, h('strong', { text: 'No se pudo cargar la información' }), h('p', { text: error.message }), h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', text: 'Reintentar', onclick: () => reload() })));
      state.classList.remove('d-none');
    }
  }

  function showState(title, text, filtered) {
    const children = [h('strong', { text: title }), h('p', { text })];
    if (filtered) children.push(h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', text: 'Limpiar filtros', onclick: clearFilters }));
    else if (config.createLabel && can(config.permissions.create)) children.push(h('a', { class: 'btn btn-primary btn-sm', href: config.createHref || `/admin/${config.key}/new`, text: `＋ ${config.createLabel}` }));
    clear(state).append(h('div', { class: 'state-box' }, h('span', { class: 'state-icon', 'aria-hidden': 'true', text: '▤' }), ...children));
    state.classList.remove('d-none');
  }

  function renderRow(record) {
    const tr = h('tr');
    config.columns.forEach((column) => tr.append(renderCell(column, record)));
    const actions = h('td', { class: 'col-actions' });
    const group = h('div', { class: 'row-actions' });
    (config.rowActions || []).filter((a) => actionVisible(a, record)).forEach((a) => group.append(actionButton(a, record, () => reload())));
    actions.append(group); tr.append(actions);
    return tr;
  }

  function clearFilters() {
    params.search = ''; searchInput.value = '';
    config.filters.forEach((f) => { params[f.name] = ''; filters[f.name]?.(''); pickers[f.name]?.clearAll(); });
    reload(1);
  }

  searchInput.addEventListener('input', debounce(() => { params.search = searchInput.value.trim(); reload(1); }, 350));
  document.querySelector('#filter-form').addEventListener('submit', (e) => e.preventDefault());
  clearButton.addEventListener('click', clearFilters);
  sizeSelect.addEventListener('change', () => { params.limit = Number(sizeSelect.value); reload(1); });
  reload(params.page);
}

async function loadSource(select, filter, current) {
  try {
    const result = await apiGet(filter.source.endpoint);
    const list = result[filter.source.path] || [];
    list.forEach((entry) => {
      const value = typeof entry === 'object' ? entry[filter.source.value] : entry;
      const label = typeof entry === 'object' ? entry[filter.source.label] : entry;
      select.append(h('option', { value: String(value), text: String(label) }));
    });
    select.value = current || '';
  } catch { /* el filtro queda sin opciones remotas */ }
}

/* =========================== FORMULARIO =========================== */
async function initForm() {
  const editing = data.mode === 'edit';
  const form = document.querySelector('#record-form');
  const loading = document.querySelector('#form-loading');
  const footer = document.querySelector('#form-footer');
  const alert = document.querySelector('#form-alert');
  const submit = document.querySelector('#form-submit');
  const baseEndpoint = config.form.endpoint || config.endpoint;
  const detailEndpoint = config.detail?.endpoint || config.endpoint;
  let record = null;

  if (editing) {
    try { record = await apiGet(`${detailEndpoint}/${data.recordId}`); }
    catch (error) { loading.classList.add('d-none'); showAlert(alert, error.message); return; }
  }
  loading.classList.add('d-none');
  const controls = buildFields(form, config.form.fields, { record, mode: editing ? 'edit' : 'create', query });
  form.classList.remove('d-none'); footer.classList.remove('d-none');

  form.addEventListener('submit', async (event) => {
    event.preventDefault(); showAlert(alert, '');
    Object.keys(controls).forEach((name) => setError(controls, name, ''));
    if (!validate(controls)) { showAlert(alert, 'Revisa los campos marcados antes de continuar.'); return; }
    const body = readValues(controls);
    submit.disabled = true; submit.querySelector('.spinner-border').classList.remove('d-none');
    try {
      const result = editing ? await api(config.form.updateMethod || 'PATCH', `${baseEndpoint}/${data.recordId}`, body) : await api('POST', baseEndpoint, body);
      const id = editing ? data.recordId : result.id;
      flash(editing ? `Los cambios del ${config.singular} se guardaron.` : `El ${config.singular} se registró correctamente.`);
      window.location.assign(config.detail && id ? `/admin/${config.key}/${id}` : `/admin/${config.key}`);
    } catch (error) {
      const placed = applyServerErrors(controls, error.fieldErrors);
      showAlert(alert, placed ? 'Revisa los campos marcados.' : error.message);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      submit.disabled = false; submit.querySelector('.spinner-border').classList.add('d-none');
    }
  });
}

/* =========================== DETALLE =========================== */
async function initDetail() {
  const root = document.querySelector('#detail-root');
  const relatedRoot = document.querySelector('#detail-related');
  const detail = config.detail;
  const endpoint = `${detail.endpoint || config.endpoint}/${data.recordId}`;

  async function load() {
    let record;
    try { record = await apiGet(endpoint); }
    catch (error) { clear(root).append(h('div', { class: 'state-box state-error' }, h('strong', { text: error.status === 404 ? 'Registro no encontrado' : 'No se pudo cargar la información' }), h('p', { text: error.message }), h('a', { class: 'btn btn-outline-secondary btn-sm', href: `/admin/${config.key}`, text: `Volver a ${config.title.toLowerCase()}` }))); return; }
    renderDetail(record);
  }

  function renderDetail(record) {
    clear(root);
    const title = tpl(detail.title, record); document.title = `${title} | Biblioteca Digital`;
    const head = h('div', { class: 'detail-head' });
    if (detail.image) head.append(record[detail.image] ? h('img', { class: 'detail-cover', src: record[detail.image], alt: `Portada de ${title}`, referrerpolicy: 'no-referrer' }) : h('div', { class: 'detail-cover cover-empty', 'aria-hidden': 'true', text: '▤' }));
    const heading = h('div', { class: 'detail-title' }, h('h1', { text: title }), detail.subtitle ? h('p', { text: tpl(detail.subtitle, record) }) : null);
    if (detail.statusKey) heading.querySelector('h1').after(renderValue(typeof record[detail.statusKey] === 'string' ? 'status' : 'boolean', record[detail.statusKey], record));
    head.append(heading);
    const actions = h('div', { class: 'heading-actions' });
    (detail.actions || []).filter((a) => actionVisible(a, record)).forEach((a) => actions.append(actionButton(a, record, load, 'md')));
    head.append(actions);
    root.append(head);

    const grid = h('dl', { class: 'detail-grid' });
    detail.fields.forEach((field) => {
      const value = field.join ? field.join.map((k) => record[k]).filter(Boolean).join(' ') : record[field.key];
      let content;
      if (field.type === 'json') content = value ? h('pre', { class: 'json-box', text: JSON.stringify(value, null, 2) }) : document.createTextNode('—');
      else if (field.type === 'link') content = value ? h('a', { class: 'table-link', href: tpl(field.href, record, true), text: String(value) }) : document.createTextNode('—');
      else if (field.type === 'longtext') content = h('span', { class: 'preline', text: value ? String(value) : '—' });
      else content = renderValue(field.type, value, record, field);
      const wide = field.type === 'longtext' || field.type === 'json';
      grid.append(h('div', { class: wide ? 'detail-wide' : '' }, h('dt', { text: field.label }), h('dd', {}, content)));
    });
    root.append(grid);

    clear(relatedRoot);
    (detail.related || []).forEach((related) => relatedRoot.append(relatedPanel(related, record)));
  }

  load();
}

function relatedPanel(related, record) {
  const panel = h('section', { class: 'panel-card related-panel' });
  const head = h('div', { class: 'panel-heading' }, h('div', {}, h('h2', { text: related.title }), related.description ? h('p', { text: related.description }) : null));
  if (related.headerAction && actionVisible(related.headerAction, record)) head.append(actionButton(related.headerAction, record));
  const body = h('tbody');
  const colCount = related.columns.length + (related.rowActions?.length ? 1 : 0);
  const state = h('div', { class: 'list-state d-none' });
  const footer = h('div', { class: 'table-footer d-none' }, h('span', {}), h('nav', { 'aria-label': 'Paginación' }, h('ul', { class: 'pagination pagination-sm mb-0' })));
  const table = h('div', { class: 'table-responsive' }, h('table', { class: 'table admin-table align-middle mb-0' },
    h('thead', {}, h('tr', {}, related.columns.map((c) => h('th', { scope: 'col', text: c.label })), related.rowActions?.length ? h('th', { class: 'col-actions' }, h('span', { class: 'visually-hidden', text: 'Acciones' })) : null)), body));
  panel.append(head, table, state, footer);

  const renderRows = (items) => {
    clear(body);
    if (!items.length) { table.classList.add('d-none'); clear(state).append(h('div', { class: 'state-box state-compact' }, h('p', { text: related.empty }))); state.classList.remove('d-none'); return; }
    table.classList.remove('d-none'); state.classList.add('d-none');
    items.forEach((row) => {
      const tr = h('tr'); related.columns.forEach((c) => tr.append(renderCell(c, row)));
      if (related.rowActions?.length) {
        const cell = h('td', { class: 'col-actions' }); const group = h('div', { class: 'row-actions' });
        related.rowActions.filter((a) => actionVisible(a, row)).forEach((a) => group.append(actionButton(a, row, () => window.location.reload())));
        cell.append(group); tr.append(cell);
      }
      body.append(tr);
    });
  };

  if (related.inline) { renderRows(record[related.inline] || []); return panel; }

  async function load(page = 1) {
    clear(body).append(h('tr', {}, h('td', { colSpan: colCount, class: 'table-loading' }, h('span', { class: 'spinner-border spinner-border-sm', 'aria-hidden': 'true' }), ' Cargando…')));
    try {
      const url = tpl(related.endpoint, record, true);
      const result = await apiGet(url, { page, limit: 5 });
      renderRows(result.items || []);
      const info = result.pagination;
      footer.classList.toggle('d-none', !info || info.pages <= 1);
      if (info && info.pages > 1) { footer.querySelector('span').textContent = `${fmtNumber(info.total)} registros`; renderPagination(footer.querySelector('ul'), info, load); }
    } catch (error) { clear(body); clear(state).append(h('div', { class: 'state-box state-error' }, h('p', { text: error.message }), h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', text: 'Reintentar', onclick: () => load(page) }))); state.classList.remove('d-none'); }
  }
  load();
  return panel;
}

if (data.page === 'list') initList();
else if (data.page === 'form') initForm();
else if (data.page === 'detail') initDetail();
