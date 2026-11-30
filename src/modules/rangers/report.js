// Report tab: the 30-second flow. Pick where and what, add photos, save.
// Saving issues the incident number first, then uploads the photos and video to it.
import { doc, runTransaction, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { esc, friendlyError, toE164 } from '../../ui.js';
import { FIRST_NUMBER, formatIncidentId, RESOURCES, seriesFor, TYPES, VIA } from './constants.js';
import { kindOf, prettySize, uploadMedia, VIDEO_WARN_BYTES } from './media.js';

const chips = (name, map) =>
  Object.entries(map)
    .map(([v, l]) => `<label class="chip"><input type="radio" name="${name}" value="${v}" required><span>${esc(l)}</span></label>`)
    .join('');

// datetime-local wants local time as YYYY-MM-DDTHH:MM
const localNow = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export function mountReport(el, { user, access }) {
  const me = { uid: user.uid, displayName: access.roster.displayName || user.email };
  let files = [];
  renderForm();
  return () => {};

  function renderForm() {
    files = [];
    el.innerHTML = `
      <h2>Report an incident</h2>
      <form id="rep" novalidate>
        <fieldset><legend>Where</legend><div class="chips">${chips('resource', RESOURCES)}</div></fieldset>
        <label>Exact spot (optional)<input name="locationDetail" placeholder="Resident lane arm, portico column…"></label>
        <fieldset><legend>What happened</legend><div class="chips">${chips('type', TYPES)}</div></fieldset>
        <label>When<input name="occurredAt" type="datetime-local" value="${localNow()}" required></label>
        <label>Description<textarea name="description" rows="3" placeholder="What you saw. Facts only."></textarea></label>

        <label class="filepick">Photos and video
          <input id="pick" type="file" accept="image/*,video/*" multiple>
        </label>
        <ul class="files" id="fileList"></ul>

        <label class="check"><input type="checkbox" id="hasVehicle"> A vehicle was involved</label>
        <div id="vehicle" hidden>
          <div class="grid2">
            <label>Plate<input name="plate" autocapitalize="characters" autocomplete="off"></label>
            <label>State<input name="state" value="FL" maxlength="2" autocapitalize="characters"></label>
            <label>Make<input name="make"></label>
            <label>Model<input name="model"></label>
          </div>
          <label>Color<input name="color"></label>
        </div>

        <details>
          <summary>How it was reported</summary>
          <label>Source<select name="reportedVia">${Object.entries(VIA)
            .map(([v, l]) => `<option value="${v}">${esc(l)}</option>`)
            .join('')}</select></label>
          <div class="grid2">
            <label>Caller name<input name="callerName"></label>
            <label>Caller phone<input name="callerPhone" type="tel"></label>
          </div>
        </details>

        <p class="note bad" id="repNote" role="alert" hidden></p>
        <button class="btn primary block" type="submit" id="saveBtn">Save report</button>
      </form>`;

    const form = el.querySelector('#rep');
    el.querySelector('#hasVehicle').addEventListener('change', (e) => (el.querySelector('#vehicle').hidden = !e.target.checked));
    el.querySelector('#pick').addEventListener('change', (e) => {
      files.push(...e.target.files);
      e.target.value = '';
      renderFiles();
    });
    el.querySelector('#fileList').addEventListener('click', (e) => {
      const b = e.target.closest('[data-rm]');
      if (!b) return;
      files.splice(+b.dataset.rm, 1);
      renderFiles();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save(form);
    });
  }

  function renderFiles() {
    el.querySelector('#fileList').innerHTML = files
      .map(
        (f, i) => `
        <li>
          <span>${kindOf(f) === 'video' ? 'Video' : 'Photo'} · ${esc(f.name)} · ${prettySize(f.size)}
            ${kindOf(f) === 'video' && f.size > VIDEO_WARN_BYTES ? '<b class="warn">Large video. Stay on Wi-Fi and keep the app open until it finishes.</b>' : ''}
          </span>
          <button type="button" class="link" data-rm="${i}" aria-label="Remove ${esc(f.name)}">Remove</button>
        </li>`,
      )
      .join('');
  }

  async function save(form) {
    const f = new FormData(form);
    const s = (k) => String(f.get(k) || '').trim();
    const note = el.querySelector('#repNote');
    const fail = (msg) => {
      note.hidden = false;
      note.textContent = msg;
      note.scrollIntoView({ block: 'center' });
    };

    const resource = s('resource');
    const type = s('type');
    const occurred = new Date(s('occurredAt'));
    if (!resource) return fail('Choose where it happened.');
    if (!type) return fail('Choose what happened.');
    if (isNaN(occurred)) return fail('Enter when it happened.');
    if (occurred > new Date(Date.now() + 5 * 60000)) return fail('The time is in the future. Check the date.');

    const hasVehicle = el.querySelector('#hasVehicle').checked;
    const series = seriesFor(resource, type);
    const btn = el.querySelector('#saveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    let incidentId;
    try {
      incidentId = await runTransaction(db, async (tx) => {
        const counterRef = doc(db, 'rangers_counters', series);
        const counter = await tx.get(counterRef);
        const number = counter.exists() ? counter.data().next : FIRST_NUMBER;
        const id = formatIncidentId(series, occurred.getFullYear(), number);
        const incRef = doc(db, 'rangers_incidents', id);
        if ((await tx.get(incRef)).exists()) throw new Error(`Incident ${id} already exists. Tell a Rangers admin: the ${series} counter needs correcting.`);
        tx.set(counterRef, { next: number + 1 });
        tx.set(incRef, {
          incidentId: id,
          series,
          resource,
          locationDetail: s('locationDetail'),
          type,
          status: 'pending',
          statusHistory: [{ status: 'pending', at: Timestamp.now(), by: me, note: 'Reported' }],
          occurredAt: Timestamp.fromDate(occurred),
          reportedBy: me,
          reportedVia: s('reportedVia') || 'in_person',
          callerName: s('callerName'),
          callerPhone: toE164(s('callerPhone')) || s('callerPhone'),
          description: s('description'),
          vehicle: hasVehicle
            ? { plate: s('plate').toUpperCase().replace(/\s+/g, ''), state: s('state').toUpperCase(), make: s('make'), model: s('model'), color: s('color'), ocrRaw: null, ocrConfidence: null }
            : null,
          media: [],
          assignedTo: null,
          noticePath: 'pending',
          noticeSentAt: null,
          challenge: null,
          resolutionNotes: '',
          createdAt: serverTimestamp(),
          completedAt: null,
        });
        return id;
      });
    } catch (e) {
      btn.disabled = false;
      btn.textContent = 'Save report';
      return fail(friendlyError(e));
    }
    renderDone(incidentId, files.slice());
  }

  // Confirmation screen. The report is already saved; uploads run here and can be retried.
  function renderDone(incidentId, queue) {
    const state = queue.map((file) => ({ file, pct: 0, status: 'waiting', error: '' }));
    const paint = () => {
      const busy = state.some((x) => x.status === 'waiting' || x.status === 'uploading');
      const failed = state.filter((x) => x.status === 'failed');
      el.innerHTML = `
        <div class="done">
          <p class="fine">Report saved</p>
          <p class="bigid">${esc(incidentId)}</p>
          <p class="banner warn">Do not discuss fault on scene. Notices are handled by the board.</p>
        </div>
        ${
          state.length
            ? `<h2>Photos and video</h2>
               <ul class="files">${state
                 .map(
                   (x) => `<li><span>${esc(x.file.name)}</span>
                     <span class="${x.status === 'failed' ? 'warn' : ''}">${
                       x.status === 'done' ? 'Uploaded' : x.status === 'failed' ? 'Failed: ' + esc(x.error) : x.status === 'uploading' ? Math.round(x.pct * 100) + '%' : 'Waiting'
                     }</span></li>`,
                 )
                 .join('')}</ul>
               ${busy ? '<p class="fine" role="status">Uploading. Keep this screen open.</p>' : ''}
               ${!busy && failed.length ? '<button class="btn primary" id="retry">Retry failed uploads</button>' : ''}`
            : ''
        }
        <div class="row">
          <a class="btn ghost" href="#/rangers/incidents/${esc(incidentId)}">Open this incident</a>
          <button class="btn ghost" id="another" ${busy ? 'disabled' : ''}>Report another</button>
        </div>`;
      el.querySelector('#another')?.addEventListener('click', renderForm);
      el.querySelector('#retry')?.addEventListener('click', () => {
        failed.forEach((x) => (x.status = 'waiting'));
        run();
      });
    };
    const run = async () => {
      for (const x of state) {
        if (x.status !== 'waiting') continue;
        x.status = 'uploading';
        paint();
        try {
          await uploadMedia(incidentId, x.file, me, {
            onProgress: (p) => {
              x.pct = p;
              if (el.isConnected) paint();
            },
          });
          x.status = 'done';
        } catch (e) {
          x.status = 'failed';
          x.error = friendlyError(e);
        }
        if (el.isConnected) paint();
      }
    };
    paint();
    run();
  }
}
