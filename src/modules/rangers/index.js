// Rangers module. This file holds the on-line Board and the Users admin panel, and hands the
// Report and Incidents tabs to their own files.
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { APP_URL, db } from '../../firebase.js';
import { RESOURCES, TYPES } from './constants.js';
import { mountIncidents } from './incidents.js';
import { mountReport } from './report.js';
import { confirmModal, esc, friendlyError, normEmail, openModal, prettyPhone, since, toast, toE164 } from '../../ui.js';

const invitedLabel = (ts) => {
  const s = since(ts);
  return !s || s === 'just now' ? 'Invited just now' : `Invited ${s} ago`;
};
const STATUS_LABEL = { active: 'Active', hold: 'On hold', deactivated: 'Deactivated' };

export function mount(el, ctx) {
  const { user, access, tab } = ctx;
  if (tab === 'report') return mountReport(el, ctx);
  if (tab === 'incidents') return mountIncidents(el, ctx);

  let members = [];
  let invites = [];
  let openIncidents = [];
  const stop = [];

  const render = () => (tab === 'users' && access.isAdmin ? renderUsers() : renderBoard());

  stop.push(
    onSnapshot(
      collection(db, 'rangers_roster'),
      (s) => {
        members = s.docs.map((d) => ({ uid: d.id, ...d.data() }));
        render();
      },
      (e) => (el.innerHTML = `<div class="card notice bad"><strong>Could not load the roster</strong><p>${esc(friendlyError(e))}</p></div>`),
    ),
  );
  if (access.isAdmin) {
    stop.push(
      onSnapshot(collection(db, 'rangers_invites'), (s) => {
        invites = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        if (tab === 'users') render();
      }),
    );
  }
  if (tab !== 'users') {
    stop.push(
      onSnapshot(query(collection(db, 'rangers_incidents'), orderBy('createdAt', 'desc'), limit(300)), (s) => {
        openIncidents = s.docs.map((d) => d.data()).filter((i) => i.status !== 'complete');
        render();
      }),
    );
  }
  // Keep "12 min" style ages fresh on the Board.
  const tick = setInterval(() => tab !== 'users' && render(), 60000);
  stop.push(() => clearInterval(tick));

  el.addEventListener('click', onClick);
  stop.push(() => el.removeEventListener('click', onClick));

  /* ---------- Board ---------- */

  function renderBoard() {
    const active = members
      .filter((m) => m.memberStatus === 'active')
      .sort((a, b) => (a.presence === b.presence ? (a.displayName || '').localeCompare(b.displayName || '') : a.presence === 'online' ? -1 : 1));
    const online = active.filter((m) => m.presence === 'online').length;

    el.innerHTML = `
      ${online === 0 ? '<div class="banner bad" role="alert">No Ranger is on-line right now.</div>' : ''}
      <h2>On-line: ${online} of ${active.length}</h2>
      <p class="fine">Tap your own tile to go on-line or off-line. Alerts go to Rangers who are on-line.</p>
      <div class="presence">
        ${active
          .map((m) => {
            const mine = m.uid === user.uid;
            const on = m.presence === 'online';
            const inner = `
              <strong>${esc(m.displayName || m.email)}${mine ? ' (you)' : ''}</strong>
              <span class="state">${on ? 'ON-LINE' : 'OFF-LINE'}</span>
              <span class="age">${esc(since(m.presenceChangedAt))}</span>`;
            return mine
              ? `<button class="ptile ${on ? 'on' : ''}" data-act="toggle" aria-pressed="${on}">${inner}</button>`
              : `<div class="ptile ${on ? 'on' : ''}">${inner}</div>`;
          })
          .join('')}
      </div>
      ${incidentList('Unassigned', openIncidents.filter((i) => i.status === 'pending'), 'Nothing waiting.')}
      ${incidentList('My open incidents', openIncidents.filter((i) => i.assignedTo?.uid === user.uid), 'None assigned to you.')}`;
  }

  function incidentList(title, items, empty) {
    return `
      <h2>${esc(title)}${items.length ? ` (${items.length})` : ''}</h2>
      <div class="list">
        ${
          items.length
            ? items
                .map(
                  (i) => `
            <a class="card incident" href="#/rangers/incidents/${encodeURIComponent(i.incidentId)}">
              <strong>${esc(i.incidentId)}</strong>
              <span>${esc(RESOURCES[i.resource] || i.resource)} · ${esc(TYPES[i.type] || i.type)} · ${esc(since(i.createdAt))}</span>
            </a>`,
                )
                .join('')
            : `<p class="fine">${esc(empty)}</p>`
        }
      </div>`;
  }

  async function togglePresence() {
    const me = members.find((m) => m.uid === user.uid);
    if (!me) return;
    try {
      await updateDoc(doc(db, 'rangers_roster', user.uid), {
        presence: me.presence === 'online' ? 'offline' : 'online',
        presenceChangedAt: serverTimestamp(),
      });
    } catch (e) {
      toast(friendlyError(e), true);
    }
  }

  /* ---------- Users (Rangers admins only) ---------- */

  function renderUsers() {
    const sorted = [...members].sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
    el.innerHTML = `
      <div class="row between">
        <h2>Rangers</h2>
        <button class="btn primary" data-act="add">Add Ranger</button>
      </div>
      <div class="list">
        ${sorted
          .map(
            (m) => `
          <div class="card person">
            <div>
              <strong>${esc(m.displayName || m.email)}</strong>
              <span>${esc(m.email)}${m.mobile ? ' · ' + esc(prettyPhone(m.mobile)) : ''}</span>
              <span class="badges">
                <i class="badge ${m.memberStatus === 'active' ? 'ok' : 'warn'}">${esc(STATUS_LABEL[m.memberStatus] || m.memberStatus)}</i>
                <i class="badge ${m.presence === 'online' ? 'ok' : ''}">${m.presence === 'online' ? 'On-line' : 'Off-line'}</i>
                ${m.isRangerAdmin ? '<i class="badge gold">Admin</i>' : ''}
              </span>
            </div>
            <button class="btn ghost" data-act="edit" data-uid="${esc(m.uid)}">Edit</button>
          </div>`,
          )
          .join('')}
      </div>
      ${
        invites.length
          ? `<h2>Waiting for first sign-in</h2>
             <div class="list">
               ${invites
                 .map(
                   (i) => `
                 <div class="card person">
                   <div><strong>${esc(i.displayName || i.id)}</strong><span>${esc(i.id)}</span>
                     <span class="badges"><i class="badge">${esc(invitedLabel(i.invitedAt))}</i>${i.isRangerAdmin ? '<i class="badge gold">Admin</i>' : ''}</span></div>
                   <button class="btn ghost" data-act="cancelInvite" data-email="${esc(i.id)}">Cancel</button>
                 </div>`,
                 )
                 .join('')}
             </div>`
          : ''
      }`;
  }

  async function openForm(member) {
    const editing = !!member;
    let notes = '';
    if (editing) {
      try {
        const n = await getDoc(doc(db, 'rangers_roster_notes', normEmail(member.email)));
        notes = n.exists() ? n.data().notes || '' : '';
      } catch {
        /* notes are optional */
      }
    }
    const m = member || { memberStatus: 'active' };
    const d = openModal(`
      <h2>${editing ? 'Edit Ranger' : 'Add Ranger'}</h2>
      <form id="rf" novalidate>
        <label>Name<input name="displayName" value="${esc(m.displayName)}" required></label>
        <label>Email<input name="email" type="email" value="${esc(m.email)}" ${editing ? 'disabled' : 'required'}></label>
        <label>Mobile (for text alerts)<input name="mobile" type="tel" value="${esc(prettyPhone(m.mobile))}" required></label>
        <label>Address<input name="address" value="${esc(m.address)}"></label>
        <label>Status
          <select name="memberStatus">
            ${Object.entries(STATUS_LABEL)
              .map(([v, l]) => `<option value="${v}" ${m.memberStatus === v ? 'selected' : ''}>${l}</option>`)
              .join('')}
          </select>
        </label>
        <label class="check"><input name="isRangerAdmin" type="checkbox" ${m.isRangerAdmin ? 'checked' : ''}> Rangers admin</label>
        <label>Notes (admins only)<textarea name="notes" rows="2">${esc(notes)}</textarea></label>
        <p class="note bad" id="formNote" role="alert" hidden></p>
        ${
          editing
            ? ''
            : '<p class="fine">Saving emails this person a link to the app. They join the roster the first time they sign in with this email address.</p>'
        }
        <div class="row end">
          ${editing && member.uid !== user.uid ? '<button class="btn danger" type="button" data-revoke>Revoke access</button>' : ''}
          <button class="btn ghost" type="button" data-close>Cancel</button>
          <button class="btn primary" type="submit">Save</button>
        </div>
      </form>`);

    const form = d.querySelector('#rf');
    const fail = (msg) => {
      const n = d.querySelector('#formNote');
      n.hidden = false;
      n.textContent = msg;
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const data = {
        displayName: String(f.get('displayName') || '').trim(),
        address: String(f.get('address') || '').trim(),
        mobile: toE164(f.get('mobile')),
        memberStatus: String(f.get('memberStatus')),
        isRangerAdmin: f.get('isRangerAdmin') === 'on',
      };
      const email = editing ? normEmail(member.email) : normEmail(f.get('email'));
      const newNotes = String(f.get('notes') || '').trim();

      if (!data.displayName) return fail('Enter a name.');
      if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Enter a valid email address.');
      if (!data.mobile) return fail('Enter a 10-digit US mobile number.');
      if (editing && member.uid === user.uid && (!data.isRangerAdmin || data.memberStatus !== 'active'))
        return fail('You cannot remove your own admin access or deactivate yourself. Ask another Rangers admin.');
      if (!editing && members.some((x) => normEmail(x.email) === email)) return fail('That email is already on the roster.');

      try {
        if (editing) {
          await updateDoc(doc(db, 'rangers_roster', member.uid), data);
        } else {
          await setDoc(doc(db, 'rangers_invites', email), {
            ...data,
            email,
            invitedBy: { uid: user.uid, email: normEmail(user.email) },
            invitedAt: serverTimestamp(),
          });
          await addDoc(collection(db, 'mail'), {
            to: email,
            message: {
              subject: 'You have been added to WSP Rangers',
              html: `<p>Hello ${esc(data.displayName)},</p>
                <p>You have been added as a Waterside Pointe Ranger.</p>
                <p>Open <a href="${APP_URL}">${APP_URL}</a> and sign in with this email address (${esc(email)}).
                If you already use the RV Lot or Parking app, use the same password. If not, enter this email,
                choose a password and press <b>Create account</b>.</p>
                <p>The app will ask you to confirm your email once before Rangers opens.</p>
                <p>Waterside Pointe Homeowners Association</p>`,
            },
          });
        }
        if (newNotes !== notes) {
          await setDoc(doc(db, 'rangers_roster_notes', email), { notes: newNotes, updatedAt: serverTimestamp() });
        }
        d.close();
        toast(editing ? 'Saved' : 'Invitation sent to ' + email);
      } catch (err) {
        fail(friendlyError(err));
      }
    });

    d.querySelector('[data-revoke]')?.addEventListener('click', async () => {
      const yes = await confirmModal({
        title: `Revoke Ranger access for ${member.displayName || member.email}?`,
        body: 'This removes them from the Rangers roster only. Their sign-in account and any RV Lot or Parking access are not touched.',
        confirmLabel: 'Revoke access',
        danger: true,
      });
      if (!yes) return;
      try {
        await deleteDoc(doc(db, 'rangers_roster', member.uid));
        await deleteDoc(doc(db, 'rangers_roster_notes', normEmail(member.email))).catch(() => {});
        d.close();
        toast('Ranger access revoked');
      } catch (err) {
        fail(friendlyError(err));
      }
    });
  }

  async function cancelInvite(email) {
    const yes = await confirmModal({
      title: 'Cancel this invitation?',
      body: `${email} will not be added to the roster when they sign in.`,
      confirmLabel: 'Cancel invitation',
      danger: true,
    });
    if (!yes) return;
    try {
      await deleteDoc(doc(db, 'rangers_invites', email));
    } catch (e) {
      toast(friendlyError(e), true);
    }
  }

  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'toggle') togglePresence();
    if (act === 'add') openForm(null);
    if (act === 'edit') openForm(members.find((m) => m.uid === b.dataset.uid));
    if (act === 'cancelInvite') cancelInvite(b.dataset.email);
  }

  return () => stop.forEach((fn) => fn());
}
