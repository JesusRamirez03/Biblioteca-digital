import { api, apiGet, clear, confirmDialog, fmtDateTime, fmtNumber, h, toast } from './core.js';

const BASE = '/api/v1/ai-assistant';
const SUGGESTIONS = ['¿Qué libros de programación tenemos disponibles?', '¿Qué préstamos están vencidos?', 'Recomiéndame libros de ciencia ficción', 'Dame un resumen de la actividad del último mes'];

const el = {
  log: document.querySelector('#chat-log'), form: document.querySelector('#chat-form'), input: document.querySelector('#chat-input'),
  send: document.querySelector('#chat-send'), counter: document.querySelector('#chat-counter'), title: document.querySelector('#chat-title'),
  list: document.querySelector('#chat-conversations'), banner: document.querySelector('#chat-banner'), archive: document.querySelector('#chat-archive'), newButton: document.querySelector('#chat-new')
};
const state = { conversations: [], currentId: null, sending: false, configured: true };

/* ---------- Utilidades de interfaz ---------- */
const atBottom = () => el.log.scrollHeight - el.log.scrollTop - el.log.clientHeight < 80;
const scrollDown = () => { el.log.scrollTop = el.log.scrollHeight; };
function append(node, { force = false } = {}) { const stick = force || atBottom(); el.log.append(node); if (stick) scrollDown(); }
function setSending(value) {
  state.sending = value;
  el.send.disabled = value || !state.configured; el.input.disabled = !state.configured;
  el.send.querySelector('.spinner-border').classList.toggle('d-none', !value);
  el.log.setAttribute('aria-busy', value ? 'true' : 'false');
}
function autosize() { el.input.style.height = 'auto'; el.input.style.height = `${Math.min(el.input.scrollHeight, 160)}px`; el.counter.textContent = `${el.input.value.length} / 2000`; }

/* ---------- Render de mensajes ---------- */
function renderData(data) {
  if (!data) return null;
  if (data.type === 'table') {
    const table = h('table', { class: 'table table-sm table-striped mb-0' }, h('thead', {}, h('tr', {}, data.columns.map((c) => h('th', { scope: 'col', text: c.label })))),
      h('tbody', {}, data.rows.map((row) => h('tr', {}, data.columns.map((c) => h('td', { text: row[c.key] === null || row[c.key] === undefined ? '—' : typeof row[c.key] === 'number' ? fmtNumber(row[c.key]) : String(row[c.key]) }))))));
    return h('div', { class: 'msg-data' }, data.title ? h('div', { class: 'msg-data-title', text: data.title }) : null, table);
  }
  if (data.type === 'list') return h('div', { class: 'msg-data' }, data.title ? h('div', { class: 'msg-data-title', text: data.title }) : null, h('ul', {}, data.items.map((i) => h('li', {}, i.title, i.subtitle ? h('small', { text: i.subtitle }) : null))));
  return null;
}

const ACTION_STATUS = { executed: ['is-executed', 'Operación realizada.'], cancelled: ['is-cancelled', 'Operación cancelada.'], expired: ['is-expired', 'La operación venció. Pide al asistente que la prepare de nuevo.'], failed: ['is-failed', 'La operación no se pudo realizar.'], confirmed: ['', 'Ejecutando…'] };

function renderActionCard(action) {
  const card = h('div', { class: 'action-card', role: 'group', 'aria-label': 'Operación pendiente de confirmación' });
  const paint = (a) => {
    clear(card);
    card.className = `action-card ${ACTION_STATUS[a.status]?.[0] || ''}`;
    card.append(h('span', { class: 'action-kicker', text: a.status === 'pending' ? 'Requiere tu confirmación' : 'Operación' }), h('h3', { text: a.summary }),
      h('dl', { class: 'action-lines' }, (a.lines || []).flatMap((l) => [h('dt', { text: l.label }), h('dd', { text: l.value })])));
    if (a.status === 'pending') {
      const note = h('p', { class: 'action-note text-danger d-none', role: 'alert' });
      const confirm = h('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Confirmar' });
      const cancel = h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', text: 'Cancelar' });
      const run = async (kind) => {
        confirm.disabled = cancel.disabled = true; note.classList.add('d-none');
        try {
          const result = await api('POST', `${BASE}/actions/${a.id}/${kind}`);
          Object.assign(a, result.action); paint(a);
          if (result.message) append(renderMessage(result.message), { force: true });
          if (kind === 'confirm') toast('Operación realizada correctamente.');
        } catch (error) {
          note.textContent = error.message; note.classList.remove('d-none'); confirm.disabled = cancel.disabled = false;
          if (/venci|ya (se )?ejecut|cancel|no est[áa] disponible|no coinciden/i.test(error.message)) refreshCurrent();
        }
      };
      confirm.addEventListener('click', () => run('confirm')); cancel.addEventListener('click', () => run('cancel'));
      card.append(h('div', { class: 'action-buttons' }, confirm, cancel, a.expiresAt ? h('span', { class: 'action-timer', dataset: { expires: a.expiresAt }, text: '' }) : null), note);
    } else {
      const text = a.status === 'executed' && a.result ? a.result : (a.status === 'failed' && a.error ? a.error : ACTION_STATUS[a.status]?.[1]);
      if (text) card.append(h('p', { class: 'action-note', text }));
    }
  };
  paint(action);
  return card;
}

function renderMessage(message, { pending = false } = {}) {
  const wrap = h('article', { class: `msg msg-${message.role} ${pending ? 'msg-pending' : ''}` });
  wrap.append(h('div', { class: 'msg-bubble', text: message.content }));
  const data = renderData(message.data); if (data) wrap.append(data);
  (message.actions || []).forEach((a) => wrap.append(renderActionCard(a)));
  if (message.createdAt) wrap.append(h('span', { class: 'msg-time', text: `${message.role === 'user' ? 'Tú' : 'Asistente'} · ${fmtDateTime(message.createdAt)}` }));
  return wrap;
}

function renderWelcome() {
  clear(el.log).append(h('div', { class: 'chat-welcome' }, h('h2', { text: '¿En qué puedo ayudarte hoy?' }), h('p', { text: 'Pregunta por libros, disponibilidad, clientes, préstamos o reportes. Si pides registrar un préstamo o una devolución, te mostraré un resumen para que lo confirmes.' }),
    h('div', { class: 'chat-suggestions' }, SUGGESTIONS.map((s) => h('button', { type: 'button', class: 'chat-suggestion', text: s, disabled: !state.configured, onclick: () => { el.input.value = s; autosize(); el.form.requestSubmit(); } })))));
}

function typingBubble() { return h('article', { class: 'msg msg-assistant', id: 'typing', 'aria-label': 'El asistente está escribiendo' }, h('div', { class: 'msg-bubble typing', role: 'status' }, h('span'), h('span'), h('span'))); }

function errorBubble(message, retryText) {
  const bubble = h('article', { class: 'msg msg-assistant msg-error', role: 'alert' }, h('div', { class: 'msg-bubble', text: message }));
  if (retryText) bubble.append(h('button', { type: 'button', class: 'btn btn-sm btn-outline-danger', text: 'Reintentar', onclick: () => { bubble.remove(); el.input.value = retryText; autosize(); el.form.requestSubmit(); } }));
  return bubble;
}

/* ---------- Conversaciones ---------- */
function renderList() {
  clear(el.list);
  if (!state.conversations.length) el.list.append(h('li', { class: 'conv-empty', text: 'Aún no tienes conversaciones.' }));
  state.conversations.forEach((c) => el.list.append(h('li', {}, h('button', { type: 'button', class: `conv-item ${c.id === state.currentId ? 'active' : ''}`, 'aria-current': c.id === state.currentId ? 'true' : undefined, onclick: () => openConversation(c.id) },
    h('strong', { text: c.title || 'Nueva conversación' }), h('small', { text: fmtDateTime(c.lastMessageAt) })))));
  el.archive.classList.toggle('d-none', !state.currentId);
}

async function loadList() { state.conversations = (await apiGet(`${BASE}/conversations`)).items; renderList(); }

async function openConversation(id) {
  if (state.sending) return;
  try {
    const data = await apiGet(`${BASE}/conversations/${id}`);
    state.currentId = id; el.title.textContent = data.title || 'Conversación';
    clear(el.log);
    if (!data.messages.length) renderWelcome(); else data.messages.forEach((m) => el.log.append(renderMessage(m)));
    scrollDown(); renderList(); el.input.focus();
  } catch (error) { toast(error.message, 'danger'); await loadList().catch(() => { }); }
}
const refreshCurrent = () => { if (state.currentId) openConversation(state.currentId); };

function newConversation() {
  if (state.sending) return;
  state.currentId = null; el.title.textContent = 'Nueva conversación'; renderWelcome(); renderList(); el.input.focus();
}

/* ---------- Envío ---------- */
el.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = el.input.value.trim();
  if (!text || state.sending || !state.configured) return;
  setSending(true);
  const welcome = el.log.querySelector('.chat-welcome'); if (welcome) clear(el.log);
  const optimistic = renderMessage({ role: 'user', content: text }, { pending: true });
  append(optimistic, { force: true }); const typing = typingBubble(); append(typing, { force: true });
  el.input.value = ''; autosize();
  try {
    if (!state.currentId) { const created = await api('POST', `${BASE}/conversations`); state.currentId = created.id; }
    const result = await api('POST', `${BASE}/conversations/${state.currentId}/messages`, { content: text });
    typing.remove(); optimistic.replaceWith(renderMessage(result.userMessage)); append(renderMessage(result.assistantMessage), { force: true });
    await loadList().catch(() => { });
    el.title.textContent = state.conversations.find((c) => c.id === state.currentId)?.title || 'Conversación';
  } catch (error) {
    typing.remove(); optimistic.remove();
    append(errorBubble(error.message || 'No se pudo obtener respuesta.', text), { force: true });
  } finally { setSending(false); el.input.focus(); }
});

el.input.addEventListener('input', autosize);
el.input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); el.form.requestSubmit(); } });
el.newButton.addEventListener('click', newConversation);
el.archive.addEventListener('click', async () => {
  if (!state.currentId || state.sending) return;
  if (!(await confirmDialog({ title: 'Archivar conversación', message: 'La conversación dejará de aparecer en tu lista y se cancelarán las operaciones pendientes. ¿Continuar?', confirmLabel: 'Archivar', danger: true }))) return;
  try { await api('DELETE', `${BASE}/conversations/${state.currentId}`); toast('Conversación archivada.'); await loadList(); newConversation(); }
  catch (error) { toast(error.message, 'danger'); }
});

/* Cuenta regresiva de las operaciones pendientes */
setInterval(() => {
  document.querySelectorAll('.action-timer[data-expires]').forEach((node) => {
    const left = Math.floor((new Date(node.dataset.expires).getTime() - Date.now()) / 1000);
    node.textContent = left > 0 ? `Vence en ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Vencida';
  });
}, 1000);

async function init() {
  autosize();
  try {
    const status = await apiGet(`${BASE}/status`);
    state.configured = status.configured;
    if (!status.configured) { el.banner.textContent = 'El asistente aún no está conectado a n8n. Configura N8N_WEBHOOK_URL y N8N_SERVICE_SECRET en el servidor (consulta docs/ai-assistant.md).'; el.banner.classList.remove('d-none'); }
    setSending(false);
    await loadList();
  } catch (error) { toast(error.message, 'danger'); }
  newConversation();
}
init();
