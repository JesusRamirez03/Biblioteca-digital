import { api, apiGet, clear, confirmDialog, h, openModal, pageData, toast, showAlert } from './core.js';

const listBox = document.querySelector('#roles-list');
const detailBox = document.querySelector('#role-detail');
const own = new Set(pageData().permissions || []);
let state = { roles: [], permissions: [], assignments: [] };
let selectedId = Number(new URLSearchParams(window.location.search).get('role')) || null;

async function load() {
  try { state = await apiGet('/api/v1/admin/roles'); }
  catch (error) { clear(detailBox).append(h('div', { class: 'state-box state-error' }, h('p', { text: error.message }), h('button', { class: 'btn btn-outline-secondary btn-sm', type: 'button', text: 'Reintentar', onclick: load }))); return; }
  if (!state.roles.some((r) => r.id === selectedId)) selectedId = state.roles[0]?.id ?? null;
  renderList(); renderDetail();
}

function renderList() {
  clear(listBox);
  state.roles.forEach((role) => listBox.append(h('button', { type: 'button', class: `role-item ${role.id === selectedId ? 'active' : ''}`, 'aria-pressed': role.id === selectedId ? 'true' : 'false', onclick: () => { selectedId = role.id; renderList(); renderDetail(); } },
    h('strong', { text: role.name }), h('small', { text: `${role.administrators} administrador(es)${role.is_system ? ' · Sistema' : ''}${role.is_active ? '' : ' · Inactivo'}` }))));
}

function renderDetail() {
  clear(detailBox);
  const role = state.roles.find((r) => r.id === selectedId);
  if (!role) { detailBox.append(h('div', { class: 'state-box' }, h('p', { text: 'No hay roles registrados.' }))); return; }
  const granted = new Set(state.assignments.filter((a) => a.role_id === role.id).map((a) => a.permission_id));
  const alert = h('div', { class: 'alert d-none', role: 'alert' });
  const head = h('div', { class: 'detail-head' }, h('div', { class: 'detail-title' }, h('h2', { text: role.name }), h('p', { text: `${role.code}${role.description ? ` · ${role.description}` : ''}` })),
    h('div', { class: 'heading-actions' },
      h('button', { type: 'button', class: 'btn btn-outline-secondary btn-sm', text: 'Editar datos', onclick: () => roleModal(role) }),
      role.is_system ? null : h('button', { type: 'button', class: `btn btn-sm ${role.is_active ? 'btn-outline-danger' : 'btn-outline-primary'}`, text: role.is_active ? 'Desactivar' : 'Activar', onclick: () => toggleActive(role) })));
  detailBox.append(head, alert);

  const boxes = new Map();
  const groups = {};
  state.permissions.forEach((p) => { (groups[p.module] ||= []).push(p); });
  const matrix = h('div', { class: 'perm-matrix' });
  Object.entries(groups).forEach(([module, perms]) => {
    const section = h('fieldset', { class: 'perm-group' }, h('legend', { text: module }));
    perms.forEach((p) => {
      const mine = own.has(p.code);
      const input = h('input', { type: 'checkbox', class: 'form-check-input', id: `perm-${p.id}`, disabled: !mine });
      input.checked = granted.has(p.id); boxes.set(p.id, input);
      section.append(h('label', { class: 'form-check perm-item', for: `perm-${p.id}` }, input, h('span', {}, h('strong', { text: p.name }), h('small', { text: mine ? p.code : `${p.code} · no puedes modificarlo` }))));
    });
    matrix.append(section);
  });
  detailBox.append(matrix);
  const save = h('button', { type: 'button', class: 'btn btn-primary', text: 'Guardar permisos' });
  save.addEventListener('click', async () => {
    save.disabled = true; showAlert(alert, '');
    try {
      const ids = [...boxes.entries()].filter(([, el]) => el.checked && !el.disabled).map(([id]) => id);
      await api('PUT', `/api/v1/admin/roles/${role.id}/permissions`, { permissionIds: ids });
      toast('Permisos actualizados.'); await load();
    } catch (error) { showAlert(alert, error.message); } finally { save.disabled = false; }
  });
  detailBox.append(h('div', { class: 'form-footer' }, save));
}

async function toggleActive(role) {
  const next = !role.is_active;
  if (!next && !(await confirmDialog({ title: 'Desactivar rol', message: 'Los administradores con este rol perderán sus permisos. ¿Deseas desactivarlo?', confirmLabel: 'Desactivar', danger: true }))) return;
  try { await api('PATCH', `/api/v1/admin/roles/${role.id}`, { isActive: next }); toast('Rol actualizado.'); await load(); } catch (error) { toast(error.message, 'danger'); }
}

function roleModal(role) {
  const editing = Boolean(role);
  const alert = h('div', { class: 'alert alert-danger d-none', role: 'alert' });
  const code = h('input', { class: 'form-control', id: 'role-code', maxlength: 60, placeholder: 'p. ej. archivista', disabled: editing }); code.value = role?.code || '';
  const name = h('input', { class: 'form-control', id: 'role-name', maxlength: 100, required: true }); name.value = role?.name || '';
  const description = h('input', { class: 'form-control', id: 'role-description', maxlength: 255 }); description.value = role?.description || '';
  const form = h('form', { id: 'role-form', class: 'row g-3', novalidate: true },
    h('div', { class: 'col-12' }, h('label', { class: 'form-label', for: 'role-code', text: 'Código' }), code, h('div', { class: 'form-text', text: editing ? 'El código no se puede cambiar.' : 'Minúsculas, números, guion o guion bajo.' })),
    h('div', { class: 'col-12' }, h('label', { class: 'form-label', for: 'role-name', text: 'Nombre' }), name),
    h('div', { class: 'col-12' }, h('label', { class: 'form-label', for: 'role-description', text: 'Descripción' }), description));
  const submit = h('button', { type: 'submit', form: 'role-form', class: 'btn btn-primary', text: editing ? 'Guardar' : 'Crear rol' });
  const modal = openModal({ title: editing ? 'Editar rol' : 'Nuevo rol', body: [alert, form], footer: [h('button', { type: 'button', class: 'btn btn-outline-secondary', 'data-bs-dismiss': 'modal', text: 'Cancelar' }), submit] });
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); showAlert(alert, '');
    if (!name.value.trim()) { showAlert(alert, 'El nombre es obligatorio.'); return; }
    submit.disabled = true;
    try {
      if (editing) await api('PATCH', `/api/v1/admin/roles/${role.id}`, { name: name.value.trim(), description: description.value.trim() || null });
      else { const created = await api('POST', '/api/v1/admin/roles', { code: code.value.trim(), name: name.value.trim(), description: description.value.trim() || null }); selectedId = created.id; }
      modal.hide(); toast(editing ? 'Rol actualizado.' : 'Rol creado.'); await load();
    } catch (error) { showAlert(alert, error.message); submit.disabled = false; }
  });
}

document.querySelector('#role-new').addEventListener('click', () => roleModal(null));
load();
