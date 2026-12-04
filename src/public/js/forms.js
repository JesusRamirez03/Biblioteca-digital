import { createPicker, h, snake, tpl, apiGet } from './core.js';

/**
 * Construcción y lectura de formularios a partir de definiciones de campos (ver src/ui/modules.ts).
 * Todo el contenido se inserta como texto (sin innerHTML).
 */
export function buildFields(container, fields, { record = null, mode = 'create', query = new URLSearchParams(), idPrefix = 'f' } = {}) {
  const controls = {};
  for (const field of fields) {
    if (field.only && field.only !== mode) continue;
    const id = `${idPrefix}-${field.name}`;
    const wrapper = h('div', { class: `col-12 ${field.col === 12 ? '' : 'col-md-6'}` });
    wrapper.append(h('label', { class: 'form-label', for: id }, field.label, field.required ? h('span', { class: 'req', text: ' *' }) : null));
    const initial = initialValue(field, record, query, mode);
    let control;

    if (field.type === 'lookup' || field.type === 'lookup-multi') {
      const multiple = field.type === 'lookup-multi';
      const items = toItems(initial, field);
      control = createPicker({ endpoint: field.lookup.endpoint, label: field.lookup.label, multiple, initial: items, id, placeholder: multiple ? 'Buscar y agregar…' : 'Buscar…' });
      controls[field.name] = { field, picker: control };
      wrapper.append(control.element);
      if (!multiple && query.get(field.prefillQuery) && !items.length) hydrateSingle(control, field, query.get(field.prefillQuery));
    } else if (field.type === 'select') {
      control = h('select', { class: 'form-select', id, name: field.name, required: field.required });
      control.append(h('option', { value: '', text: field.required ? 'Selecciona…' : '— Sin especificar —' }));
      (field.options || []).forEach((o) => control.append(h('option', { value: o.value, text: o.label })));
      if (field.lookup) loadSelectOptions(control, field, initial);
      else control.value = initial ?? '';
      controls[field.name] = { field, input: control };
      wrapper.append(control);
    } else if (field.type === 'textarea') {
      control = h('textarea', { class: 'form-control', id, name: field.name, rows: 3, maxlength: field.maxLength, placeholder: field.placeholder, required: field.required });
      control.value = initial ?? '';
      controls[field.name] = { field, input: control };
      wrapper.append(control);
    } else {
      control = h('input', { class: 'form-control', id, name: field.name, type: field.type === 'readonly' ? 'text' : field.type, maxlength: field.maxLength, min: field.min, max: field.max, step: field.step, placeholder: field.placeholder, required: field.required, autocomplete: field.type === 'password' ? 'new-password' : 'off', minlength: field.type === 'password' ? field.min : undefined });
      if (field.type === 'date' && initial) control.value = String(initial).slice(0, 10);
      else control.value = initial ?? '';
      controls[field.name] = { field, input: control };
      wrapper.append(control);
    }
    if (field.help) wrapper.append(h('div', { class: 'form-text', text: field.help }));
    wrapper.append(h('div', { class: 'invalid-feedback', id: `${id}-error` }));
    container.append(wrapper);
  }
  return controls;
}

function initialValue(field, record, query, mode) {
  if (mode === 'action') { // ventanas de acción: solo valueKey explícito o valor por defecto
    if (field.valueKey && record?.[field.valueKey] != null) return record[field.valueKey];
    return field.default !== undefined ? tpl(field.default, record || {}) : '';
  }
  if (record) {
    const key = field.valueKey || snake(field.name);
    if (record[key] !== undefined && record[key] !== null) return record[key];
  }
  if (field.prefillQuery && query.get(field.prefillQuery)) return query.get(field.prefillQuery);
  if (field.default !== undefined) return record ? tpl(field.default, record) : field.default;
  return '';
}

function toItems(value, field) {
  if (!Array.isArray(value)) return [];
  return value.filter((v) => v && typeof v === 'object').map((v) => ({ id: v.id, label: tpl(field.lookup.label, v), data: v }));
}

async function hydrateSingle(picker, field, id) {
  try {
    const data = await apiGet(field.lookup.endpoint, { id });
    const item = (data.items || [])[0];
    if (item) picker.setItems([{ id: item.id, label: tpl(field.lookup.label, item), data: item }]);
  } catch { /* se puede seleccionar manualmente */ }
}

async function loadSelectOptions(select, field, initial) {
  try {
    const data = await apiGet(field.lookup.endpoint);
    (data.items || []).forEach((it) => select.append(h('option', { value: it.id, text: tpl(field.lookup.label, it) })));
    select.value = initial ?? '';
  } catch { /* el select queda sin opciones remotas */ }
}

/** Convierte el formulario en el cuerpo JSON que espera la API. */
export function readValues(controls) {
  const body = {};
  for (const [name, { field, input, picker }] of Object.entries(controls)) {
    if (picker) { body[name] = field.type === 'lookup-multi' ? picker.getValue().map(Number) : (picker.getValue() === null ? null : Number(picker.getValue())); continue; }
    const raw = input.value;
    if (field.type === 'number' || field.numeric) body[name] = raw === '' ? null : Number(raw);
    else if (field.type === 'password') body[name] = raw;
    else if (field.type === 'select' && field.required) body[name] = raw;
    else { const text = raw.trim(); body[name] = text === '' ? (field.required ? '' : null) : text; }
  }
  return body;
}

/** Validación del navegador (complementaria: el servidor siempre valida). */
export function validate(controls) {
  let firstInvalid = null;
  for (const [name, { field, input, picker }] of Object.entries(controls)) {
    const message = picker ? pickerMessage(field, picker) : (input.checkValidity() ? '' : input.validationMessage || 'Valor no válido.');
    setError(controls, name, message);
    if (message && !firstInvalid) firstInvalid = (picker ? picker.input : input);
  }
  firstInvalid?.focus();
  return !firstInvalid;
}
function pickerMessage(field, picker) {
  const empty = field.type === 'lookup-multi' ? picker.getValue().length === 0 : picker.getValue() === null;
  return field.required && empty ? 'Selecciona al menos una opción.' : '';
}

export function setError(controls, name, message) {
  const entry = controls[name]; if (!entry) return;
  const target = entry.picker ? entry.picker.input : entry.input;
  target.classList.toggle('is-invalid', Boolean(message));
  const box = target.closest('div[class*="col-"]')?.querySelector('.invalid-feedback');
  if (box) { box.textContent = message || ''; box.classList.toggle('d-block', Boolean(message)); }
}

/** Muestra errores devueltos por Zod (fieldErrors) junto a cada campo. Devuelve true si alguno se asignó. */
export function applyServerErrors(controls, fieldErrors = {}) {
  let any = false;
  for (const [name, messages] of Object.entries(fieldErrors)) {
    if (controls[name] && messages?.length) { setError(controls, name, messages[0]); any = true; }
  }
  return any;
}
