const form = document.querySelector('#login-form');
const alertBox = document.querySelector('#login-alert');
const submit = document.querySelector('#login-submit');

function showError(message) {
  alertBox.textContent = message;
  alertBox.className = 'alert alert-danger';
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  alertBox.className = 'alert d-none';
  const buttonLabel = submit.querySelector('.button-label');
  const spinner = submit.querySelector('.spinner-border');
  submit.disabled = true;
  buttonLabel.textContent = 'Validando…';
  spinner.classList.remove('d-none');
  try {
    const tokenResponse = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
    const tokenPayload = await tokenResponse.json();
    if (!tokenResponse.ok || !tokenPayload.success) throw new Error('No fue posible preparar el inicio de sesión.');
    const body = Object.fromEntries(new FormData(form).entries());
    const response = await fetch('/api/v1/auth/login', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': tokenPayload.data.csrfToken },
      body: JSON.stringify(body)
    });
    const payload = await response.json();
    if (!response.ok || !payload.success) throw new Error(payload.message || 'No fue posible iniciar sesión.');
    window.location.assign('/admin');
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Ocurrió un error inesperado.');
  } finally {
    submit.disabled = false;
    buttonLabel.textContent = 'Entrar al panel';
    spinner.classList.add('d-none');
  }
});
