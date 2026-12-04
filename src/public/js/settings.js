import { api, apiGet, clear, h, toast, fmtDateTime } from './core.js';

const META = {
  loan_duration_days: { label: 'Duración del préstamo (días)', type: 'number', min: 1, max: 365, step: 1, help: 'Días por defecto hasta el vencimiento.' },
  max_active_loans_per_client: { label: 'Máximo de ejemplares activos por cliente', type: 'number', min: 1, max: 50, step: 1, help: 'Límite de ejemplares prestados al mismo tiempo.' },
  fine_enabled: { label: 'Multas por retraso habilitadas', type: 'boolean', help: 'Si se desactiva, las devoluciones tardías no generan multa.' },
  fine_daily_rate: { label: 'Tarifa diaria de multa', type: 'number', min: 0, max: 10000, step: 0.01, help: 'Importe por día de retraso.' },
  fine_grace_days: { label: 'Días de gracia', type: 'number', min: 0, max: 365, step: 1, help: 'Días de retraso sin multa.' },
  fine_max_amount: { label: 'Importe máximo por multa', type: 'number', min: 0, max: 1000000, step: 0.01, help: 'Tope de la multa por ejemplar.' },
  fine_currency: { label: 'Moneda (código de 3 letras)', type: 'text', maxLength: 3, help: 'Por ejemplo, MXN.' }
};

const root = document.querySelector('#settings-root');

async function load() {
  let items;
  try { items = await apiGet('/api/v1/system/settings'); }
  catch (error) { clear(root).append(h('div', { class: 'state-box state-error' }, h('p', { text: error.message }), h('button', { class: 'btn btn-outline-secondary btn-sm', type: 'button', text: 'Reintentar', onclick: load }))); return; }
  clear(root);
  const list = h('div', { class: 'settings-list' });
  items.forEach((item) => {
    const meta = META[item.setting_key];
    const value = item.setting_value;
    const id = `set-${item.setting_key}`;
    if (!meta) { list.append(h('div', { class: 'setting-row' }, h('div', { class: 'setting-text' }, h('strong', { text: item.setting_key }), h('small', { text: item.description || 'Solo lectura' })), h('code', { text: JSON.stringify(value) }))); return; }
    const input = meta.type === 'boolean'
      ? h('div', { class: 'form-check form-switch' }, h('input', { class: 'form-check-input', type: 'checkbox', role: 'switch', id }))
      : h('input', { class: 'form-control setting-input', id, type: meta.type, min: meta.min, max: meta.max, step: meta.step, maxlength: meta.maxLength });
    const control = meta.type === 'boolean' ? input.querySelector('input') : input;
    if (meta.type === 'boolean') control.checked = Boolean(value); else control.value = value ?? '';
    const error = h('div', { class: 'invalid-feedback' });
    const button = h('button', { type: 'button', class: 'btn btn-outline-primary btn-sm', text: 'Guardar' });
    button.addEventListener('click', async () => {
      control.classList.remove('is-invalid'); error.classList.remove('d-block');
      let payload;
      if (meta.type === 'boolean') payload = control.checked;
      else if (meta.type === 'number') payload = control.value === '' ? NaN : Number(control.value);
      else payload = control.value.trim().toUpperCase();
      if (typeof payload === 'number' && Number.isNaN(payload)) { control.classList.add('is-invalid'); error.textContent = 'Escribe un número válido.'; error.classList.add('d-block'); return; }
      button.disabled = true;
      try { await api('PATCH', `/api/v1/system/settings/${item.setting_key}`, { value: payload }); toast('Configuración guardada.'); }
      catch (e) { control.classList.add('is-invalid'); error.textContent = e.message; error.classList.add('d-block'); }
      finally { button.disabled = false; }
    });
    list.append(h('div', { class: 'setting-row' },
      h('div', { class: 'setting-text' }, h('label', { for: id, text: meta.label }), h('small', { text: meta.help }), item.updated_at ? h('small', { class: 'text-secondary', text: `Actualizado: ${fmtDateTime(item.updated_at)}` }) : null),
      h('div', { class: 'setting-control' }, input, error, button)));
  });
  root.append(list);
}
load();
