import { api, showAlert, toast } from './core.js';

const form = document.querySelector('#password-form');
const alert = document.querySelector('#password-alert');
const submit = document.querySelector('#password-submit');
const field = (id) => form.querySelector(`#${id}`);
const setInvalid = (input, message) => { input.classList.toggle('is-invalid', Boolean(message)); const box = input.parentElement.querySelector('.invalid-feedback'); if (box) { box.textContent = message || ''; box.classList.toggle('d-block', Boolean(message)); } };

form.addEventListener('submit', async (event) => {
  event.preventDefault(); showAlert(alert, '');
  const current = field('currentPassword'); const next = field('newPassword'); const confirm = field('confirmPassword');
  [current, next, confirm].forEach((i) => setInvalid(i, ''));
  let valid = true;
  if (!current.value) { setInvalid(current, 'Escribe tu contraseña actual.'); valid = false; }
  if (next.value.length < 12) { setInvalid(next, 'Debe tener al menos 12 caracteres.'); valid = false; }
  if (confirm.value !== next.value) { setInvalid(confirm, 'Las contraseñas no coinciden.'); valid = false; }
  if (!valid) return;
  submit.disabled = true; submit.querySelector('.spinner-border').classList.remove('d-none');
  try {
    await api('POST', '/api/v1/auth/change-password', { currentPassword: current.value, newPassword: next.value });
    form.reset(); toast('Contraseña actualizada correctamente.');
  } catch (error) { showAlert(alert, error.message); }
  finally { submit.disabled = false; submit.querySelector('.spinner-border').classList.add('d-none'); }
});
