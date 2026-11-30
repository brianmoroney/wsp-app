// Small shared helpers used by the shell and every module.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const normEmail = (s) => String(s ?? '').trim().toLowerCase();

// US numbers to E.164 (+1XXXXXXXXXX). Returns '' when the input is not a usable number.
export function toE164(s) {
  const d = String(s ?? '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return '';
}

export function prettyPhone(e164) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164 || '');
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164 || '';
}

// "just now", "12 min", "3 hr", "2 days"
export function since(ts) {
  if (!ts) return '';
  const ms = Date.now() - (ts.toMillis ? ts.toMillis() : +ts);
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} hr`;
  const d = Math.round(hr / 24);
  return `${d} day${d === 1 ? '' : 's'}`;
}

export function toast(msg, bad = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.setAttribute('role', 'status');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

// Modal built on <dialog>. `html` is the body; returns the dialog element.
export function openModal(html) {
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.innerHTML = html;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => {
    if (e.target === d || e.target.closest('[data-close]')) d.close();
  });
  d.showModal();
  return d;
}

// Yes/no confirmation. Resolves true when the person confirms.
export function confirmModal({ title, body, confirmLabel, danger = false }) {
  return new Promise((resolve) => {
    const d = openModal(`
      <h2>${esc(title)}</h2>
      <p>${esc(body)}</p>
      <div class="row end">
        <button class="btn ghost" data-close>Cancel</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(confirmLabel)}</button>
      </div>`);
    let yes = false;
    d.querySelector('[data-yes]').addEventListener('click', () => {
      yes = true;
      d.close();
    });
    d.addEventListener('close', () => resolve(yes));
  });
}

export function friendlyError(e) {
  const code = e?.code || '';
  if (code === 'permission-denied') return 'You do not have permission to do that.';
  if (code === 'unavailable') return 'No connection. Check your signal and try again.';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found')
    return 'That email and password did not match. Use Forgot password to reset it.';
  if (code === 'auth/email-already-in-use') return 'An account already exists for that email. Sign in instead.';
  if (code === 'auth/weak-password') return 'Choose a password of at least 6 characters.';
  if (code === 'auth/invalid-email') return 'Enter a valid email address.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Wait a few minutes and try again.';
  return e?.message || 'Something went wrong.';
}

// A modal with a form. `fields` is the form's inner HTML. Resolves to the FormData, or null if cancelled.
export function formModal({ title, fields, submitLabel = 'Save', danger = false }) {
  return new Promise((resolve) => {
    const d = openModal(`
      <h2>${esc(title)}</h2>
      <form>
        ${fields}
        <div class="row end">
          <button class="btn ghost" type="button" data-close>Cancel</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" type="submit">${esc(submitLabel)}</button>
        </div>
      </form>`);
    let result = null;
    d.querySelector('form').addEventListener('submit', (e) => {
      e.preventDefault();
      result = new FormData(e.target);
      d.close();
    });
    d.addEventListener('close', () => resolve(result));
  });
}
