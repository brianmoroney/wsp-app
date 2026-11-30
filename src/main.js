// The shell: sign-in, home, and the frame every module runs inside.
import './styles.css';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { auth } from './firebase.js';
import { esc, friendlyError, toast } from './ui.js';
import { LEGACY, MODULES } from './modules/registry.js';

const root = document.getElementById('app');
let user = null;
let access = {}; // module id -> result of its access check
let unmount = null; // cleanup for the module on screen

onAuthStateChanged(auth, async (u) => {
  user = u;
  access = {};
  if (u) {
    root.innerHTML = '<p class="boot">Loading…</p>';
    await loadAccess();
  }
  route();
});
window.addEventListener('hashchange', route);

async function loadAccess() {
  await Promise.all(
    MODULES.map(async (m) => {
      try {
        access[m.id] = await m.access(user);
      } catch (e) {
        access[m.id] = { state: 'error', message: friendlyError(e) };
      }
    }),
  );
}

// Addresses look like  #/rangers/board  or  #/rangers/incidents/WSP-GC-2026-0100
function route() {
  if (unmount) {
    unmount();
    unmount = null;
  }
  if (!user) return renderSignIn();
  const [, modId, tab, ...rest] = location.hash.split('/');
  const mod = MODULES.find((m) => m.id === modId);
  if (mod && access[mod.id]?.state === 'ok') return renderModule(mod, tab, rest);
  renderHome();
}

/* ---------- Sign-in ---------- */

function renderSignIn() {
  root.innerHTML = `
    <div class="signin">
      <div class="brand">
        <h1>Waterside Pointe</h1>
        <p>Board and volunteer tools</p>
      </div>
      <form class="card" id="signinForm" novalidate>
        <label>Email<input id="email" type="email" autocomplete="username" inputmode="email" required></label>
        <label>Password<input id="pass" type="password" autocomplete="current-password" required></label>
        <p class="note" id="authNote" role="alert" hidden></p>
        <button class="btn primary block" type="submit">Sign in</button>
        <div class="row between">
          <button class="link" type="button" id="forgot">Forgot password</button>
          <button class="link" type="button" id="create">Create account</button>
        </div>
      </form>
      <p class="fine">Use the same email and password as the RV Lot and Parking apps.</p>
    </div>`;

  const $ = (id) => root.querySelector('#' + id);
  const note = (msg, bad = true) => {
    const n = $('authNote');
    n.hidden = false;
    n.className = 'note' + (bad ? ' bad' : ' ok');
    n.textContent = msg;
  };
  const creds = () => ({ email: $('email').value.trim(), pass: $('pass').value });

  $('signinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { email, pass } = creds();
    if (!email || !pass) return note('Enter your email and password.');
    try {
      await signInWithEmailAndPassword(auth, email, pass);
    } catch (err) {
      note(friendlyError(err));
    }
  });
  $('create').addEventListener('click', async () => {
    const { email, pass } = creds();
    if (!email || !pass) return note('Enter your email and choose a password, then press Create account.');
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      sendEmailVerification(cred.user).catch(() => {});
    } catch (err) {
      note(friendlyError(err));
    }
  });
  $('forgot').addEventListener('click', async () => {
    const { email } = creds();
    if (!email) return note('Enter your email first, then press Forgot password.');
    try {
      await sendPasswordResetEmail(auth, email);
      note('Password reset email sent. Check your inbox.', false);
    } catch (err) {
      note(friendlyError(err));
    }
  });
}

/* ---------- Home ---------- */

function header(title, back) {
  return `
    <header class="top">
      ${back ? '<a class="back" href="#/" aria-label="Home">‹ Home</a>' : ''}
      <h1>${esc(title)}</h1>
      <button class="link light" id="signout">Sign out</button>
    </header>`;
}

function renderHome() {
  const open = MODULES.filter((m) => access[m.id]?.state === 'ok');
  const verify = MODULES.filter((m) => access[m.id]?.state === 'verify');
  const inactive = MODULES.filter((m) => access[m.id]?.state === 'inactive');
  const errors = MODULES.filter((m) => access[m.id]?.state === 'error');

  const tiles = open
    .map(
      (m) => `
      <a class="tile" href="#/${m.id}/${m.tabs(access[m.id])[0].id}">
        <strong>${esc(m.name)}</strong><span>${esc(m.blurb)}</span>
      </a>`,
    )
    .join('');

  const notices = [
    ...verify.map(
      (m) => `
      <div class="card notice">
        <strong>Confirm your email to open ${esc(m.name)}</strong>
        <p>You have been added to ${esc(m.name)}. Before it opens, confirm that <b>${esc(user.email)}</b> is yours.
        Press the first button, open the email we send, tap its link, then come back and press the second.</p>
        <div class="row">
          <button class="btn primary" id="sendVerify">Send confirmation email</button>
          <button class="btn ghost" id="checkVerify">I've confirmed it</button>
        </div>
      </div>`,
    ),
    ...inactive.map(
      (m) => `
      <div class="card notice">
        <strong>${esc(m.name)} access is ${access[m.id].status === 'hold' ? 'on hold' : 'turned off'}</strong>
        <p>Contact a ${esc(m.name)} admin if you think this is a mistake.</p>
      </div>`,
    ),
    ...errors.map(
      (m) => `
      <div class="card notice bad">
        <strong>${esc(m.name)} could not be checked</strong>
        <p>${esc(access[m.id].message)}</p>
        <button class="btn ghost" id="retry">Try again</button>
      </div>`,
    ),
  ].join('');

  const none =
    !tiles && !notices
      ? `<div class="card notice">
           <strong>Nothing here for this account yet</strong>
           <p>You are signed in as <b>${esc(user.email)}</b>, but this account has not been given access to any
           board or volunteer tools. If you volunteer for the Association, ask a board member to add you.</p>
         </div>`
      : '';

  root.innerHTML = `
    ${header('Waterside Pointe')}
    <main class="page">
      ${notices}${none}
      ${tiles ? `<h2>Your tools</h2><div class="tiles">${tiles}</div>` : ''}
      <h2>Other WSP apps</h2>
      <div class="tiles">
        ${LEGACY.map(
          (l) => `<a class="tile quiet" href="${l.url}" target="_blank" rel="noopener">
                    <strong>${esc(l.name)} ↗</strong><span>${esc(l.blurb)}</span></a>`,
        ).join('')}
      </div>
      <p class="fine">Signed in as ${esc(user.email)}</p>
    </main>`;

  wireSignOut();
  root.querySelector('#sendVerify')?.addEventListener('click', async () => {
    try {
      await sendEmailVerification(user);
      toast('Confirmation email sent to ' + user.email);
    } catch (e) {
      toast(friendlyError(e), true);
    }
  });
  root.querySelector('#checkVerify')?.addEventListener('click', async () => {
    await user.reload();
    if (!auth.currentUser.emailVerified) return toast('Not confirmed yet. Tap the link in the email first.', true);
    await auth.currentUser.getIdToken(true); // the security rules read "verified" from the token
    user = auth.currentUser;
    await loadAccess();
    route();
  });
  root.querySelector('#retry')?.addEventListener('click', async () => {
    await loadAccess();
    route();
  });
}

function wireSignOut() {
  root.querySelector('#signout')?.addEventListener('click', () => signOut(auth));
}

/* ---------- Module frame ---------- */

async function renderModule(mod, tabId, rest = []) {
  const a = access[mod.id];
  const tabs = mod.tabs(a);
  const tab = tabs.find((t) => t.id === tabId) || tabs[0];

  root.innerHTML = `
    ${header(mod.name, true)}
    <main class="page" id="moduleMain"><p class="boot">Loading…</p></main>
    <nav class="tabs" aria-label="${esc(mod.name)} sections">
      ${tabs
        .map(
          (t) =>
            `<a href="#/${mod.id}/${t.id}" ${t.id === tab.id ? 'aria-current="page"' : ''}>${esc(t.label)}</a>`,
        )
        .join('')}
    </nav>`;
  wireSignOut();

  const mount = root.querySelector('#moduleMain');
  try {
    const { mount: mountModule } = await mod.load();
    if (!mount.isConnected) return; // the person moved on while the module was downloading
    unmount = mountModule(mount, { user, access: a, tab: tab.id, rest });
  } catch (e) {
    mount.innerHTML = `<div class="card notice bad"><strong>Could not open ${esc(mod.name)}</strong><p>${esc(friendlyError(e))}</p></div>`;
  }
}
