import { api, showFlash } from './core.js';

/* Carcasa del panel: menú lateral, fecha, cierre de sesión y mensajes diferidos. */
document.querySelector('#sidebar-toggle')?.addEventListener('click', () => document.body.classList.toggle('sidebar-open'));
document.querySelector('#sidebar-backdrop')?.addEventListener('click', () => document.body.classList.remove('sidebar-open'));

const today = document.querySelector('#today-label');
if (today) today.textContent = new Intl.DateTimeFormat('es-MX', { dateStyle: 'full' }).format(new Date());

document.querySelector('#logout-button')?.addEventListener('click', async (event) => {
  const button = event.currentTarget; button.disabled = true;
  try { await api('POST', '/api/v1/auth/logout'); } catch { /* la sesión puede haber expirado */ }
  window.location.assign('/login');
});

showFlash();
