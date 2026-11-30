// Incidents tab: the list, and one incident with its photos, history and the actions that move
// it through its lifecycle (who may do what is in lifecycle-rules.js).
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { esc, formModal, friendlyError, prettyPhone, since, toast } from '../../ui.js';
import { RESOURCES, STATUSES, TYPES, VIA } from './constants.js';
import { createNotice, detailRows, editDetails, openNotice, openReport } from './documents.js';
import { applyAction } from './lifecycle.js';
import { ACTIONS, actionsFor, NOTICE_PATHS } from './lifecycle-rules.js';
import { mediaUrl, uploadMedia } from './media.js';

const when = (ts) =>
  ts?.toDate ? ts.toDate().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';

export function mountIncidents(el, { user, access, rest }) {
  const me = { uid: user.uid, displayName: access.roster.displayName || user.email };
  const incidentId = rest?.[0] ? decodeURIComponent(rest[0]) : null;
  return incidentId ? mountDetail(incidentId) : mountList();

  /* ---------- List ---------- */

  function mountList() {
    let all = [];
    let filter = 'open';
    const paint = () => {
      const counts = Object.fromEntries(Object.keys(STATUSES).map((s) => [s, all.filter((i) => i.status === s).length]));
      const shown = all.filter((i) => (filter === 'open' ? i.status !== 'complete' : i.status === filter));
      el.innerHTML = `
        <h2>Incidents</h2>
        <div class="chips" role="group" aria-label="Filter by status">
          <button class="chipbtn" data-f="open" aria-pressed="${filter === 'open'}">Open <b>${all.length - counts.complete}</b></button>
          ${Object.entries(STATUSES)
            .map(([s, l]) => `<button class="chipbtn" data-f="${s}" aria-pressed="${filter === s}">${esc(l)} <b>${counts[s]}</b></button>`)
            .join('')}
        </div>
        <div class="list">
          ${
            shown.length
              ? shown
                  .map(
                    (i) => `
              <a class="card incident" href="#/rangers/incidents/${encodeURIComponent(i.incidentId)}">
                <strong>${esc(i.incidentId)}</strong>
                <span>${esc(RESOURCES[i.resource] || i.resource)} · ${esc(TYPES[i.type] || i.type)}${i.description ? ' · ' + esc(i.description.slice(0, 80)) : ''}</span>
                <span class="badges">
                  <i class="badge ${i.status === 'complete' ? 'ok' : i.status === 'pending' ? 'warn' : ''}">${esc(STATUSES[i.status] || i.status)}</i>
                  <i class="badge">${esc(i.assignedTo?.displayName || 'Unassigned')}</i>
                  <i class="badge">${esc(since(i.createdAt))}</i>
                </span>
              </a>`,
                  )
                  .join('')
              : '<p class="fine">Nothing here.</p>'
          }
        </div>`;
    };
    const click = (e) => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      filter = b.dataset.f;
      paint();
    };
    el.addEventListener('click', click);
    const stop = onSnapshot(
      query(collection(db, 'rangers_incidents'), orderBy('createdAt', 'desc'), limit(300)),
      (s) => {
        all = s.docs.map((d) => d.data());
        paint();
      },
      (e) => (el.innerHTML = `<div class="card notice bad"><strong>Could not load incidents</strong><p>${esc(friendlyError(e))}</p></div>`),
    );
    return () => {
      stop();
      el.removeEventListener('click', click);
    };
  }

  /* ---------- Detail ---------- */

  function mountDetail(id) {
    const urls = new Map(); // storage path -> download URL, fetched once
    let inc = null;
    let uploading = '';

    const row = (label, value) => (value ? `<div class="kv"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>` : '');

    const paint = () => {
      if (!inc) return;
      const v = inc.vehicle;
      el.innerHTML = `
        <a class="link" href="#/rangers/incidents">‹ All incidents</a>
        <h2>${esc(inc.incidentId)}</h2>
        <span class="badges">
          <i class="badge ${inc.status === 'complete' ? 'ok' : 'warn'}">${esc(STATUSES[inc.status] || inc.status)}</i>
          <i class="badge">${esc(inc.assignedTo?.displayName || 'Unassigned')}</i>
        </span>
        <div class="row actions">
          ${actionsFor(inc, user.uid, access.isAdmin)
            .map((a, n) => {
              const label = a === 'assign' && inc.assignedTo ? 'Reassign…' : ACTIONS[a].label;
              const quiet = a === 'note' || a === 'setStatus' || a === 'assign' || a === 'closeNoNotice' || n > 0;
              return `<button class="btn ${quiet ? 'ghost' : 'primary'}" data-action="${a}">${esc(label)}</button>`;
            })
            .join('')}
        </div>
        <div class="row actions">
          <button class="btn ghost" data-doc="details">Edit details</button>
          <button class="btn ghost" data-doc="report">Incident report</button>
          ${access.isAdmin ? '<button class="btn ghost" data-doc="notice">Create notice</button>' : ''}
        </div>
        <dl class="card">
          ${row('Where', (RESOURCES[inc.resource] || inc.resource) + (inc.locationDetail ? ' · ' + inc.locationDetail : ''))}
          ${row('What', TYPES[inc.type] || inc.type)}
          ${row('When', when(inc.occurredAt))}
          ${row('Reported by', `${inc.reportedBy?.displayName || ''} · ${when(inc.createdAt)}`)}
          ${row('Source', VIA[inc.reportedVia] || inc.reportedVia)}
          ${row('Caller', [inc.callerName, prettyPhone(inc.callerPhone)].filter(Boolean).join(' · '))}
          ${row('Description', inc.description)}
          ${v ? row('Vehicle', [v.plate && `${v.plate} (${v.state || '?'})`, v.color, v.make, v.model].filter(Boolean).join(' · ')) : ''}
          ${detailRows(inc).map(([l, val]) => row(l, val)).join('')}
          ${inc.noticeSentAt ? row('Notice', `${NOTICE_PATHS[inc.noticePath] || inc.noticePath} · ${when(inc.noticeSentAt)}`) : ''}
          ${inc.challenge ? row('Challenge', inc.challenge.summary + (inc.challenge.resolvedAt ? `\nOutcome: ${inc.challenge.outcome}` : '')) : ''}
          ${inc.resolutionNotes ? row('Resolution', inc.resolutionNotes) : ''}
        </dl>

        ${
          (inc.notices || []).length
            ? `<h2>Notices</h2><div class="list">${inc.notices
                .map(
                  (n, i) => `<button class="card incident" data-notice="${i}">
                    <strong>${esc(n.title)}</strong>
                    <span>${esc(NOTICE_PATHS[n.type] || n.type)} · created ${esc(when(n.createdAt))} by ${esc(n.by?.displayName || '')} · respond by ${esc(n.dueDate)}</span>
                  </button>`,
                )
                .join('')}</div>`
            : ''
        }

        <h2>Photos and video</h2>
        <div class="gallery">
          ${
            (inc.media || []).length
              ? inc.media
                  .map((m) => {
                    const u = urls.get(m.path);
                    const body = !u
                      ? '<div class="ph">Loading…</div>'
                      : m.kind === 'video'
                        ? `<video src="${esc(u)}" controls preload="metadata" playsinline></video>`
                        : `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${esc(m.name || 'Incident photo')}" loading="lazy"></a>`;
                    return `<figure>${body}<figcaption>${esc(m.uploadedBy?.displayName || '')} · ${esc(when(m.uploadedAt))}</figcaption></figure>`;
                  })
                  .join('')
              : '<p class="fine">None yet.</p>'
          }
        </div>
        <label class="filepick">Add photos or video
          <input id="more" type="file" accept="image/*,video/*" multiple ${uploading ? 'disabled' : ''}>
        </label>
        ${uploading ? `<p class="fine" role="status">${esc(uploading)}</p>` : ''}

        <h2>History</h2>
        <ol class="timeline">
          ${(inc.statusHistory || [])
            .map(
              (h) => `<li><strong>${h.kind === 'note' ? 'Note' : esc(STATUSES[h.status] || h.status)}</strong>
                <span>${esc(h.by?.displayName || '')} · ${esc(when(h.at))}${h.note ? ' · ' + esc(h.note) : ''}</span></li>`,
            )
            .join('')}
        </ol>`;
      el.querySelector('#more')?.addEventListener('change', addMore);
      el.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => act(b.dataset.action)));
      el.querySelectorAll('[data-doc]').forEach((b) =>
        b.addEventListener('click', () => {
          if (b.dataset.doc === 'details') editDetails(inc, me);
          if (b.dataset.doc === 'report') openReport(inc, me);
          if (b.dataset.doc === 'notice') createNotice(inc, { ...me, isAdmin: access.isAdmin });
        }),
      );
      el.querySelectorAll('[data-notice]').forEach((b) => b.addEventListener('click', () => openNotice(inc, inc.notices[+b.dataset.notice])));
    };

    const noteField = (label, required) =>
      `<label>${esc(label)}<textarea name="note" rows="3" ${required ? 'required' : ''}></textarea></label>`;

    // Collects whatever the action needs, then applies it.
    async function act(action) {
      let payload = {};
      if (action === 'assign') {
        let roster;
        try {
          roster = (await getDocs(collection(db, 'rangers_roster'))).docs
            .map((d) => ({ uid: d.id, ...d.data() }))
            .filter((m) => m.memberStatus === 'active')
            .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
        } catch (e) {
          return toast(friendlyError(e), true);
        }
        const f = await formModal({
          title: `Assign ${id}`,
          fields: `<label>Ranger<select name="uid" required>${roster
            .map((m) => `<option value="${esc(m.uid)}" ${m.uid === inc.assignedTo?.uid ? 'selected' : ''}>${esc(m.displayName || m.email)}${m.presence === 'online' ? ' (on-line)' : ''}</option>`)
            .join('')}</select></label>`,
          submitLabel: 'Assign',
        });
        if (!f) return;
        const m = roster.find((x) => x.uid === f.get('uid'));
        payload = { uid: m.uid, displayName: m.displayName || m.email };
      } else if (action === 'notice') {
        const f = await formModal({
          title: 'Mark notice sent',
          fields: `<fieldset><legend>How the cost is being pursued</legend><div class="chips">${Object.entries(NOTICE_PATHS)
            .map(([v, l]) => `<label class="chip"><input type="radio" name="noticePath" value="${v}" required><span>${esc(l)}</span></label>`)
            .join('')}</div></fieldset>${noteField('Note (optional)', false)}`,
          submitLabel: 'Mark notice sent',
        });
        if (!f) return;
        payload = { noticePath: f.get('noticePath'), note: f.get('note') };
      } else if (action === 'setStatus') {
        const f = await formModal({
          title: 'Change status',
          fields: `<p class="fine">For corrections. The change and your reason go into the history.</p>
            <label>New status<select name="status">${Object.entries(STATUSES)
              .filter(([s]) => s !== inc.status)
              .map(([s, l]) => `<option value="${s}">${esc(l)}</option>`)
              .join('')}</select></label>${noteField('Reason', true)}`,
          submitLabel: 'Change status',
        });
        if (!f) return;
        payload = { status: f.get('status'), note: f.get('note') };
      } else if (action !== 'claim') {
        const ask = {
          investigate: ['Start investigating', 'Note (optional)', false],
          closeNoNotice: ['Close without a notice', 'Why no notice is being sent', true],
          challenge: ['Log challenge', 'What is being challenged, and by whom', true],
          complete: ['Complete this incident', inc.challenge ? 'Outcome of the challenge' : 'How it was resolved', true],
          note: ['Add note', 'Note', true],
        }[action];
        const f = await formModal({ title: ask[0], fields: noteField(ask[1], ask[2]), submitLabel: ask[0] });
        if (!f) return;
        payload = { note: f.get('note') };
      }
      try {
        await applyAction(id, action, me, payload);
      } catch (e) {
        toast(friendlyError(e), true);
      }
    }

    const loadUrls = () =>
      (inc.media || [])
        .filter((m) => !urls.has(m.path))
        .forEach((m) => {
          urls.set(m.path, '');
          mediaUrl(m.path)
            .then((u) => urls.set(m.path, u))
            .catch(() => urls.delete(m.path))
            .finally(() => el.isConnected && !uploading && paint());
        });

    async function addMore(e) {
      const picked = [...e.target.files];
      let failed = 0;
      for (const [n, file] of picked.entries()) {
        uploading = `Uploading ${n + 1} of ${picked.length}. Keep this screen open.`;
        paint();
        try {
          await uploadMedia(id, file, me);
        } catch (err) {
          failed++;
          toast(`${file.name}: ${friendlyError(err)}`, true);
        }
      }
      uploading = '';
      paint();
      if (!failed) toast(picked.length === 1 ? 'Uploaded' : `${picked.length} files uploaded`);
    }

    const stop = onSnapshot(
      doc(db, 'rangers_incidents', id),
      (s) => {
        if (!s.exists()) {
          el.innerHTML = `<a class="link" href="#/rangers/incidents">‹ All incidents</a>
            <div class="card notice bad"><strong>${esc(id)} was not found</strong><p>Check the number, or pick it from the list.</p></div>`;
          return;
        }
        inc = s.data();
        loadUrls();
        paint();
      },
      (e) => (el.innerHTML = `<div class="card notice bad"><strong>Could not load ${esc(id)}</strong><p>${esc(friendlyError(e))}</p></div>`),
    );
    return stop;
  }
}
