import { api, apiGet, clear, confirmDialog, createPicker, fmtDate, flash, h, showAlert, statusPill, toast, toInputDate } from './core.js';

const state = { client: null, copies: [], settings: { loanDurationDays: 14, maxActiveLoans: 5 } };
const alertBox = document.querySelector('#loan-alert');
const clientCard = document.querySelector('#client-card');
const tbody = document.querySelector('#selected-copies');
const summary = document.querySelector('#loan-summary');
const review = document.querySelector('#loan-review');
const dueInput = document.querySelector('#due-at');
const notes = document.querySelector('#loan-notes');

function clientProblem(client) {
  if (!client) return 'Selecciona un cliente.';
  if (client.status !== 'active') return `El cliente está ${client.status === 'blocked' ? 'bloqueado' : 'inactivo'} y no puede recibir préstamos.`;
  if (Number(client.active_loans) + state.copies.length > state.settings.maxActiveLoans) return `Se superaría el límite de ${state.settings.maxActiveLoans} ejemplares activos por cliente.`;
  return '';
}

function render() {
  // Tarjeta del cliente
  clear(clientCard);
  if (state.client) {
    const c = state.client;
    clientCard.classList.remove('d-none');
    clientCard.append(h('div', {}, h('strong', { text: c.name }), statusPill(c.status)), h('small', { text: [c.email, c.phone].filter(Boolean).join(' · ') || 'Sin datos de contacto' }),
      h('small', { text: `Ejemplares activos: ${c.active_loans} de ${state.settings.maxActiveLoans} permitidos${Number(c.overdue_loans) ? ` · ${c.overdue_loans} vencido(s)` : ''}` }));
    if (Number(c.overdue_loans) > 0) clientCard.append(h('div', { class: 'alert alert-warning mb-0 mt-2', text: 'El cliente tiene ejemplares vencidos pendientes de devolución.' }));
  } else clientCard.classList.add('d-none');

  // Ejemplares seleccionados
  clear(tbody);
  if (!state.copies.length) tbody.append(h('tr', {}, h('td', { colSpan: 3, class: 'table-empty', text: 'Aún no has agregado ejemplares.' })));
  state.copies.forEach((copy) => tbody.append(h('tr', {}, h('td', { text: copy.title }), h('td', { text: copy.copy_code }), h('td', { class: 'col-actions' }, h('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', text: 'Quitar', onclick: () => { state.copies = state.copies.filter((x) => x.id !== copy.id); render(); } })))));

  // Resumen
  const problem = clientProblem(state.client);
  clear(summary).append(
    ...row('Cliente', state.client ? state.client.name : '—'),
    ...row('Ejemplares', String(state.copies.length)),
    ...row('Vence', dueInput.value ? fmtDate(`${dueInput.value}T12:00:00`) : '—'),
    ...row('Activos tras el préstamo', state.client ? `${Number(state.client.active_loans) + state.copies.length} / ${state.settings.maxActiveLoans}` : '—'));
  if (state.client && problem) summary.append(h('dd', { class: 'summary-warning', text: problem }));
  review.disabled = Boolean(problem) || !state.copies.length;
}
const row = (label, value) => [h('dt', { text: label }), h('dd', { text: value })];

function addCopy(item) {
  if (state.copies.some((c) => c.id === item.id)) { toast('Ese ejemplar ya está en la lista.', 'warning'); return; }
  state.copies.push({ id: item.id, copy_code: item.data.copy_code, title: item.data.title });
  render();
}

async function init() {
  try {
    state.settings = await apiGet('/api/v1/lookups/loan-settings');
  } catch (error) { showAlert(alertBox, error.message); }
  const due = new Date(); due.setDate(due.getDate() + state.settings.loanDurationDays);
  dueInput.value = toInputDate(due);
  const min = new Date(); min.setDate(min.getDate() + 1); dueInput.min = toInputDate(min);
  document.querySelector('#due-help').textContent = `Por defecto: ${state.settings.loanDurationDays} días a partir de hoy.`;

  const clientPicker = createPicker({
    endpoint: '/api/v1/lookups/clients', label: '{name}', placeholder: 'Buscar cliente por nombre, correo o teléfono…', id: 'client-search',
    onChange: (_value, items) => { state.client = items[0]?.data || null; render(); }
  });
  document.querySelector('#client-picker').append(clientPicker.element);
  const preset = new URLSearchParams(window.location.search).get('clientId');
  if (preset) {
    try { const result = await apiGet('/api/v1/lookups/clients', { id: preset }); const c = (result.items || [])[0]; if (c) clientPicker.setItems([{ id: c.id, label: c.name, data: c }]); } catch { /* selección manual */ }
  }

  const copyPicker = createPicker({
    endpoint: '/api/v1/lookups/copies/available', label: '{title} · {copy_code}', multiple: true, placeholder: 'Buscar ejemplar disponible…', id: 'copy-search',
    onChange: (_value, items) => { if (!items.length) return; items.forEach(addCopy); copyPicker.setItems([]); }
  });
  document.querySelector('#copy-picker').append(copyPicker.element);
  dueInput.addEventListener('change', render);
  render();
}

review.addEventListener('click', async () => {
  showAlert(alertBox, '');
  if (!dueInput.value) { showAlert(alertBox, 'Selecciona la fecha de vencimiento.'); return; }
  const due = new Date(`${dueInput.value}T23:59:59`);
  if (due.getTime() <= Date.now()) { showAlert(alertBox, 'La fecha de vencimiento debe ser posterior a hoy.'); return; }
  const list = state.copies.map((c) => `• ${c.title} (${c.copy_code})`).join('\n');
  const accepted = await confirmDialog({ title: 'Confirmar préstamo', confirmLabel: 'Registrar préstamo', message: `Cliente: ${state.client.name}\nVence: ${fmtDate(due)}\n\nEjemplares:\n${list}` });
  if (!accepted) return;
  review.disabled = true;
  try {
    const result = await api('POST', '/api/v1/loans', { clientId: state.client.id, copyIds: state.copies.map((c) => c.id), dueAt: due.toISOString(), notes: notes.value.trim() || null });
    flash(`Préstamo ${result.loanNumber} registrado correctamente.`);
    window.location.assign(`/admin/loans/${result.id}`);
  } catch (error) { showAlert(alertBox, error.message); window.scrollTo({ top: 0, behavior: 'smooth' }); render(); }
});

init();
