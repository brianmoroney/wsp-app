// Incidents tab: the list, and a read-only view of one incident with its photos and history.
// Assigning, status changes and notices arrive with the lifecycle milestone.
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { esc, friendlyError, prettyPhone, since, toast } from '../../ui.js';
import { RESOURCES, STATUSES, TYPES, VIA } from './constants.js';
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
        <dl class="card">
          ${row('Where', (RESOURCES[inc.resource] || inc.resource) + (inc.locationDetail ? ' · ' + inc.locationDetail : ''))}
          ${row('What', TYPES[inc.type] || inc.type)}
          ${row('When', when(inc.occurredAt))}
          ${row('Reported by', `${inc.reportedBy?.displayName || ''} · ${when(inc.createdAt)}`)}
          ${row('Source', VIA[inc.reportedVia] || inc.reportedVia)}
          ${row('Caller', [inc.callerName, prettyPhone(inc.callerPhone)].filter(Boolean).join(' · '))}
          ${row('Description', inc.description)}
          ${v ? row('Vehicle', [v.plate && `${v.plate} (${v.state || '?'})`, v.color, v.make, v.model].filter(Boolean).join(' · ')) : ''}
        </dl>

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
              (h) => `<li><strong>${esc(STATUSES[h.status] || h.status)}</strong>
                <span>${esc(h.by?.displayName || '')} · ${esc(when(h.at))}${h.note ? ' · ' + esc(h.note) : ''}</span></li>`,
            )
            .join('')}
        </ol>`;
      el.querySelector('#more')?.addEventListener('change', addMore);
    };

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
