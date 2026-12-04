import { apiGet, clear, fmtDate, fmtDateTime, fmtMoney, fmtNumber, h, LABELS, showAlert, statusPill, toast } from './core.js';

const get = (object, path) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), object);
const COLORS = { blue: '#2563eb', green: '#16a34a', amber: '#d97706', red: '#dc2626', gray: '#6b7280' };

function emptyItem(text) { return h('li', { class: 'feed-empty', text }); }

function renderLists(d) {
  const top = clear(document.querySelector('#top-books'));
  if (!d.topBooks.length) top.append(emptyItem('Aún no hay préstamos registrados.'));
  const max = Math.max(1, ...d.topBooks.map((b) => Number(b.loans)));
  d.topBooks.forEach((b, i) => top.append(h('li', { class: 'rank-item' }, h('span', { class: 'rank-pos', text: String(i + 1) }), h('div', { class: 'rank-body' }, h('a', { class: 'table-link', href: `/admin/books/${b.id}`, text: b.title }), h('div', { class: 'rank-bar' }, h('span', { class: 'rank-fill', dataset: { w: String(Math.round((Number(b.loans) / max) * 100)) } }))), h('strong', { text: fmtNumber(b.loans) }))));
  top.querySelectorAll('.rank-fill').forEach((el) => { el.style.width = `${el.dataset.w}%`; });

  const returns = clear(document.querySelector('#recent-returns'));
  if (!d.recentReturns.length) returns.append(emptyItem('Aún no hay devoluciones.'));
  d.recentReturns.forEach((r) => returns.append(h('li', { class: 'feed-item' }, h('div', {}, h('strong', { text: r.title }), h('small', { text: `${r.client} · ${r.loan_number}` })), h('div', { class: 'feed-meta' }, statusPill(r.copy_condition), h('small', { text: fmtDateTime(r.returned_at) })))));

  const activity = clear(document.querySelector('#recent-activity'));
  if (!d.activity.length) activity.append(emptyItem('Sin movimientos recientes.'));
  d.activity.forEach((a) => activity.append(h('li', { class: 'feed-item' }, h('div', {}, h('strong', { text: `${LABELS[a.movement_type] || a.movement_type} · ${a.copy_code}` }), h('small', { text: `${a.title}${a.administrator ? ` · ${a.administrator}` : ''}` })), h('div', { class: 'feed-meta' }, h('small', { text: fmtDateTime(a.moved_at) })))));
}

function renderCharts(d) {
  if (!window.Chart) { document.querySelectorAll('.chart-box').forEach((box) => { clear(box).append(h('p', { class: 'text-secondary small', text: 'No se pudo cargar la librería de gráficas.' })); }); return; }
  new window.Chart(document.querySelector('#trend-chart'), {
    type: 'line',
    data: {
      labels: d.trend.map((t) => fmtDate(`${t.day}T12:00:00`).replace(/ de \d{4}$/, '')), datasets: [
        { label: 'Préstamos', data: d.trend.map((t) => t.loans), borderColor: COLORS.blue, backgroundColor: 'rgba(37,99,235,.12)', tension: 0.3, fill: true },
        { label: 'Devoluciones', data: d.trend.map((t) => t.returns), borderColor: COLORS.green, backgroundColor: 'rgba(22,163,74,.1)', tension: 0.3, fill: true }]
    },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
  });
  const other = Math.max(0, d.copies.total - d.copies.available - d.copies.onLoan);
  new window.Chart(document.querySelector('#copies-chart'), {
    type: 'doughnut',
    data: { labels: ['Disponibles', 'Prestados', 'Otros estados'], datasets: [{ data: [d.copies.available, d.copies.onLoan, other], backgroundColor: [COLORS.green, COLORS.blue, COLORS.gray] }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, cutout: '62%' }
  });
}

async function init() {
  try {
    const d = await apiGet('/api/v1/system/dashboard');
    document.querySelectorAll('[data-stat]').forEach((el) => { el.textContent = fmtNumber(get(d, el.dataset.stat)); });
    document.querySelector('#outstanding-fines').textContent = fmtMoney(d.outstandingFines);
    renderLists(d); renderCharts(d);
  } catch (error) { toast(error.message, 'danger'); showAlert(document.querySelector('#global-alert'), error.message); }
}
init();
