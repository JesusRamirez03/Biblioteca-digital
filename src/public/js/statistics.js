import { apiGet, clear, fmtMoney, fmtNumber, h, LABELS, showAlert, toInputDate, toast } from './core.js';

const form = document.querySelector('#stats-form');
const from = document.querySelector('#stats-from'); const to = document.querySelector('#stats-to'); const group = document.querySelector('#stats-group');
const charts = {};
const COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#6b7280', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c'];

const params = new URLSearchParams(window.location.search);
const end = new Date(); const start = new Date(); start.setDate(start.getDate() - 29);
from.value = params.get('from') || toInputDate(start); to.value = params.get('to') || toInputDate(end); group.value = params.get('group') || 'day';

function chart(key, canvas, config) { charts[key]?.destroy(); charts[key] = new window.Chart(document.querySelector(canvas), config); }

function kpis(d) {
  const items = [
    ['Préstamos del periodo', d.period.loans, 'blue'], ['Devoluciones del periodo', d.period.returns, 'green'], ['Préstamos activos', d.totals.activeLoans, 'violet'],
    ['Ejemplares vencidos', d.totals.overdueCopies, 'amber'], ['Multas generadas', fmtMoney(d.period.finesCharged), 'amber'], ['Multas cobradas', fmtMoney(d.period.finesCollected), 'green'],
    ['Libros', d.totals.books, 'blue'], ['Ejemplares', d.totals.copies, 'green'], ['Clientes', `${fmtNumber(d.totals.clients)}`, 'violet']];
  const box = clear(document.querySelector('#stats-kpis'));
  items.forEach(([label, value, tone]) => box.append(h('article', { class: 'stat-card' }, h('div', { class: 'stat-top' }, h('span', { text: label }), h('span', { class: `stat-icon ${tone}`, 'aria-hidden': 'true', text: '●' })), h('strong', { text: typeof value === 'number' ? fmtNumber(value) : value }))));
}

function ranking(selector, items, label, href) {
  const list = clear(document.querySelector(selector));
  if (!items.length) { list.append(h('li', { class: 'feed-empty', text: 'Sin datos en el periodo.' })); return; }
  const max = Math.max(1, ...items.map((i) => Number(i.loans)));
  items.forEach((item, i) => {
    const fill = h('span', { class: 'rank-fill' }); fill.style.width = `${Math.round((Number(item.loans) / max) * 100)}%`;
    list.append(h('li', { class: 'rank-item' }, h('span', { class: 'rank-pos', text: String(i + 1) }), h('div', { class: 'rank-body' }, href ? h('a', { class: 'table-link', href: href(item), text: item[label] }) : h('span', { text: item[label] }), h('div', { class: 'rank-bar' }, fill)), h('strong', { text: fmtNumber(item.loans) })));
  });
}

async function load() {
  const query = { from: from.value, to: to.value, group: group.value };
  history.replaceState(null, '', `?${new URLSearchParams(query)}`);
  try {
    const d = await apiGet('/api/v1/statistics/summary', query);
    kpis(d);
    document.querySelector('#period-caption').textContent = `Del ${d.range.from} al ${d.range.to}, por ${{ day: 'día', week: 'semana', month: 'mes' }[d.range.group]}`;
    if (!window.Chart) { toast('No se pudo cargar la librería de gráficas.', 'danger'); }
    else {
      chart('period', '#period-chart', { type: 'bar', data: { labels: d.byPeriod.map((p) => p.period), datasets: [{ label: 'Préstamos', data: d.byPeriod.map((p) => p.loans), backgroundColor: '#2563eb' }, { label: 'Devoluciones', data: d.byPeriod.map((p) => p.returns), backgroundColor: '#16a34a' }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } } });
      const keys = Object.keys(d.copiesByStatus);
      chart('status', '#status-chart', { type: 'doughnut', data: { labels: keys.map((k) => LABELS[k] || k), datasets: [{ data: keys.map((k) => d.copiesByStatus[k]), backgroundColor: ['#16a34a', '#2563eb', '#d97706', '#dc2626', '#6b7280'] }] }, options: { responsive: true, maintainAspectRatio: false, cutout: '60%', plugins: { legend: { position: 'bottom' } } } });
      chart('category', '#category-chart', { type: 'bar', data: { labels: d.byCategory.map((c) => c.category), datasets: [{ label: 'Préstamos', data: d.byCategory.map((c) => c.loans), backgroundColor: COLORS }] }, options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } } } } });
    }
    ranking('#stats-top-books', d.topBooks, 'title', (b) => `/admin/books/${b.id}`);
    ranking('#stats-top-clients', d.topClients, 'name', (c) => `/admin/clients/${c.id}`);
    exportLinks();
  } catch (error) { showAlert(document.querySelector('#global-alert'), error.message); }
}

function exportLinks() {
  const reports = [['loans', 'Préstamos'], ['returns', 'Devoluciones'], ['top-books', 'Libros más solicitados'], ['top-clients', 'Clientes más activos'], ['overdue', 'Vencidos (actual)'], ['inventory', 'Inventario (actual)']];
  const box = clear(document.querySelector('#export-links'));
  reports.forEach(([report, label]) => box.append(h('a', { class: 'btn btn-outline-secondary btn-sm', href: `/api/v1/statistics/export?${new URLSearchParams({ report, from: from.value, to: to.value })}`, download: '', text: `⬇ ${label}` })));
}

form.addEventListener('submit', (event) => { event.preventDefault(); if (from.value > to.value) { showAlert(document.querySelector('#global-alert'), 'La fecha inicial no puede ser posterior a la final.'); return; } showAlert(document.querySelector('#global-alert'), ''); load(); });
load();
