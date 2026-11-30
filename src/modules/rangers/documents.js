// Paperwork for an incident: the details form (person involved, police report, insurance, repair
// cost), the printable incident report, and notices.
// Documents open as a clean page with a Print / Save as PDF button. On a phone, the print screen's
// share button sends the PDF by text, email or AirDrop.
import { arrayUnion, doc, getDoc, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { esc, formModal, friendlyError, openModal, prettyPhone, toast } from '../../ui.js';
import { RESOURCES, STATUSES, TYPES, VIA } from './constants.js';
import { NOTICE_PATHS } from './lifecycle-rules.js';
import { mediaUrl } from './media.js';
import { fillNotice, NOTICE_DEFAULTS, noticeValues } from './notice-template.js';

const ORG = 'Waterside Pointe Homeowners Association, Inc.';
const RELATIONSHIPS = { owner: 'Owner', tenant: 'Tenant', guest: 'Guest', vendor: 'Vendor or contractor', unknown: 'Unknown' };
const when = (ts) => (ts?.toDate ? ts.toDate().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const money = (n) => (n || n === 0 ? '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');

/* ---------- Summaries shown on the incident screen ---------- */

export function detailRows(inc) {
  const p = inc.party, pol = inc.police, ins = inc.insurance, c = inc.cost;
  return [
    p && ['Person involved', [p.name, RELATIONSHIPS[p.relationship], p.lotAddress && 'Lot: ' + p.lotAddress, p.ownerName && 'Lot owner: ' + p.ownerName, prettyPhone(p.phone), p.email, p.mailingAddress].filter(Boolean).join(' · ')],
    pol && ['Police report', [pol.reportNumber && 'No. ' + pol.reportNumber, pol.agency, pol.officer && 'Officer ' + pol.officer].filter(Boolean).join(' · ')],
    ins && ['Insurance', [ins.company, ins.policyNumber && 'Policy ' + ins.policyNumber, ins.claimNumber && 'Claim ' + ins.claimNumber, ins.insuredName && 'Insured: ' + ins.insuredName, ins.adjuster && 'Adjuster: ' + ins.adjuster, ins.adjusterContact].filter(Boolean).join(' · ')],
    c && ['Repair cost', [money(c.amount), c.description].filter(Boolean).join(' · ')],
  ].filter((r) => r && r[1]);
}

/* ---------- Details form ---------- */

const GROUPS = {
  party: ['Person involved', [
    ['name', 'Name'], ['relationship', 'Relationship to the community', RELATIONSHIPS], ['lotAddress', 'Waterside Pointe lot address'],
    ['ownerName', 'Lot owner, if different'], ['mailingAddress', 'Mailing address for notices'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'],
  ]],
  police: ['Police report', [['reportNumber', 'Report number'], ['agency', 'Agency'], ['officer', 'Officer']]],
  insurance: ['Insurance', [
    ['company', 'Insurance company'], ['policyNumber', 'Policy number'], ['claimNumber', 'Claim number'],
    ['insuredName', 'Name of insured'], ['adjuster', 'Adjuster'], ['adjusterContact', 'Adjuster phone or email'],
  ]],
  cost: ['Repair cost', [['amount', 'Amount ($)', 'number'], ['description', 'What the amount covers']]],
};

export async function editDetails(inc, me) {
  const field = (g, [k, label, kind]) => {
    const val = inc[g]?.[k] ?? '';
    const name = `${g}.${k}`;
    if (kind && typeof kind === 'object')
      return `<label>${esc(label)}<select name="${name}"><option value=""></option>${Object.entries(kind)
        .map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${esc(l)}</option>`)
        .join('')}</select></label>`;
    return `<label>${esc(label)}<input name="${name}" type="${kind === 'number' ? 'number' : kind || 'text'}" ${kind === 'number' ? 'step="0.01" min="0" inputmode="decimal"' : ''} value="${esc(val)}"></label>`;
  };
  const f = await formModal({
    title: `Details for ${inc.incidentId}`,
    fields: Object.entries(GROUPS)
      .map(([g, [title, fields]]) => `<details ${inc[g] || g === 'police' ? 'open' : ''}><summary>${esc(title)}</summary>${fields.map((x) => field(g, x)).join('')}</details>`)
      .join(''),
  });
  if (!f) return;

  const patch = {};
  const changed = [];
  for (const [g, [title, fields]] of Object.entries(GROUPS)) {
    const obj = {};
    for (const [k, , kind] of fields) {
      const raw = String(f.get(`${g}.${k}`) || '').trim();
      if (raw) obj[k] = kind === 'number' ? Number(raw) : raw;
    }
    const next = Object.keys(obj).length ? obj : null;
    if (JSON.stringify(next) !== JSON.stringify(inc[g] ?? null)) {
      patch[g] = next;
      changed.push(title.toLowerCase());
    }
  }
  if (!changed.length) return;
  try {
    await updateDoc(doc(db, 'rangers_incidents', inc.incidentId), {
      ...patch,
      statusHistory: arrayUnion({ status: inc.status, kind: 'note', at: Timestamp.now(), by: me, note: 'Details updated: ' + changed.join(', ') }),
    });
    toast('Details saved');
  } catch (e) {
    toast(friendlyError(e), true);
  }
}

/* ---------- Printable page ---------- */

function openSheet(title, paperHtml) {
  const s = document.createElement('div');
  s.className = 'sheet';
  s.innerHTML = `
    <div class="bar">
      <button class="btn ghost" data-x>Close</button>
      <span>${esc(title)}</span>
      <button class="btn primary" data-print>Print / Save as PDF</button>
    </div>
    <article class="paper">${paperHtml}</article>`;
  const prevTitle = document.title;
  document.title = title; // becomes the PDF's file name
  document.body.appendChild(s);
  document.body.classList.add('has-sheet');
  s.querySelector('[data-print]').addEventListener('click', () => window.print());
  s.querySelector('[data-x]').addEventListener('click', () => {
    s.remove();
    document.body.classList.remove('has-sheet');
    document.title = prevTitle;
  });
}

const letterhead = (subtitle) => `<header class="lh"><strong>${ORG}</strong><span>${esc(subtitle)}</span></header>`;
const kv = (label, value) => (value ? `<tr><th>${esc(label)}</th><td>${esc(value)}</td></tr>` : '');

/* ---------- Incident report ---------- */

export async function openReport(inc, me) {
  const f = await formModal({
    title: 'Incident report',
    fields: `
      <p class="fine">Choose what goes in this copy. A copy for the police or an insurer usually leaves the last two off.</p>
      <label class="check"><input type="checkbox" name="party" checked> Person involved, insurance and repair cost</label>
      <label class="check"><input type="checkbox" name="caller"> Who called it in</label>
      <label class="check"><input type="checkbox" name="history"> Internal history and notes</label>`,
    submitLabel: 'Create report',
  });
  if (!f) return;
  const opt = { party: f.has('party'), caller: f.has('caller'), history: f.has('history') };

  const photos = (inc.media || []).filter((m) => m.kind === 'image');
  const videos = (inc.media || []).filter((m) => m.kind === 'video');
  const urls = await Promise.all(photos.map((m) => mediaUrl(m.path).catch(() => '')));
  const v = inc.vehicle;
  const rows = Object.fromEntries(detailRows(inc));

  openSheet(`${inc.incidentId} Incident Report`, `
    ${letterhead('Incident Report')}
    <h1>${esc(inc.incidentId)}</h1>
    <table class="kvt">
      ${kv('Location', [RESOURCES[inc.resource] || inc.resource, inc.locationDetail].filter(Boolean).join(', '))}
      ${kv('Type', TYPES[inc.type] || inc.type)}
      ${kv('Date and time', when(inc.occurredAt))}
      ${kv('Reported', `${when(inc.createdAt)} by ${inc.reportedBy?.displayName || ''}`)}
      ${kv('How reported', VIA[inc.reportedVia] || inc.reportedVia)}
      ${opt.caller ? kv('Caller', [inc.callerName, prettyPhone(inc.callerPhone)].filter(Boolean).join(', ')) : ''}
      ${kv('Status', STATUSES[inc.status] || inc.status)}
      ${kv('Police report', rows['Police report'])}
      ${v ? kv('Vehicle', [v.color, v.make, v.model, v.plate && `${v.state || ''} plate ${v.plate}`.trim()].filter(Boolean).join(', ')) : ''}
      ${opt.party ? kv('Person involved', rows['Person involved']) + kv('Insurance', rows['Insurance']) + kv('Repair cost', rows['Repair cost']) : ''}
    </table>
    ${inc.description ? `<h2>Description</h2><p class="pre">${esc(inc.description)}</p>` : ''}
    ${
      photos.length
        ? `<h2>Photographs</h2><div class="photos">${photos
            .map((m, i) => (urls[i] ? `<figure><img src="${esc(urls[i])}" alt=""><figcaption>${esc(when(m.uploadedAt))} · ${esc(m.uploadedBy?.displayName || '')}</figcaption></figure>` : ''))
            .join('')}</div>`
        : ''
    }
    ${videos.length ? `<h2>Video on file</h2><ul>${videos.map((m) => `<li>${esc(m.name || 'Video')} · uploaded ${esc(when(m.uploadedAt))}</li>`).join('')}</ul>` : ''}
    ${
      opt.history
        ? `<h2>History</h2><table class="kvt">${(inc.statusHistory || [])
            .map((h) => kv(when(h.at), `${h.kind === 'note' ? 'Note' : STATUSES[h.status] || h.status} · ${h.by?.displayName || ''}${h.note ? ' · ' + h.note : ''}`))
            .join('')}</table>`
        : ''
    }
    <footer>Prepared ${esc(new Date().toLocaleString([], { dateStyle: 'long', timeStyle: 'short' }))} by ${esc(me.displayName)} from the Association's incident record ${esc(inc.incidentId)}.</footer>`);
}

/* ---------- Notices ---------- */

async function loadTemplates() {
  const t = structuredClone(NOTICE_DEFAULTS);
  let custom = false;
  try {
    const s = await getDoc(doc(db, 'rangers_config', 'notices'));
    if (s.exists()) for (const k of Object.keys(t)) if (s.data()[k]?.body) (t[k] = { ...t[k], ...s.data()[k] }), (custom = true);
  } catch {
    /* fall back to the built-in wording */
  }
  return { t, custom };
}

export function openNotice(inc, n) {
  const p = inc.party || {};
  openSheet(`${inc.incidentId} Notice`, `
    ${letterhead('')}
    <p>${esc(n.date)}</p>
    <p class="pre">${esc([n.name || p.name, n.mailingAddress || p.mailingAddress].filter(Boolean).join('\n'))}</p>
    <p><strong>Re: ${esc(n.title)} (${esc(inc.incidentId)})</strong></p>
    <div class="pre letter">${esc(n.body)}</div>`);
}

export async function createNotice(inc, me) {
  const { t, custom } = await loadTemplates();
  const first = await formModal({
    title: `Create notice for ${inc.incidentId}`,
    fields: `
      ${custom ? '' : '<p class="note bad">The wording is a starting draft that Association counsel has not reviewed. Have it reviewed before the first notice goes out.</p>'}
      <fieldset><legend>Type of notice</legend><div class="chips">${Object.entries(NOTICE_PATHS)
        .map(([v, l]) => `<label class="chip"><input type="radio" name="type" value="${v}" ${inc.noticePath === v ? 'checked' : ''} required><span>${esc(l)}</span></label>`)
        .join('')}</div></fieldset>
      <label>Days to respond (the letter shows the date)<input name="days" type="number" min="1" max="90" value="14" required></label>`,
    submitLabel: 'Next',
  });
  if (!first) return;
  const type = first.get('type');
  const days = Number(first.get('days')) || 14;
  const today = new Date();
  const values = noticeValues(
    { ...inc, occurredAt: inc.occurredAt?.toDate ? inc.occurredAt.toDate() : null },
    { resource: RESOURCES[inc.resource] || inc.resource },
    today,
    days,
  );
  const { text, missing } = fillNotice(t[type].body, values);

  const d = openModal(`
    <h2>${esc(t[type].title)}</h2>
    ${missing.length ? `<p class="note bad">Still missing: ${esc(missing.join(', '))}. Close this and use Edit details to add them, or type them in below where you see [BRACKETS].</p>` : ''}
    ${text.includes('[How to pay') ? '<p class="note bad">Replace the [How to pay] line with payment instructions.</p>' : ''}
    <label>Letter text (edit freely for this notice)<textarea id="nb" rows="16">${esc(text)}</textarea></label>
    ${me.isAdmin ? `<details><summary>Change the standard wording</summary>
      <p class="fine">This is the template every new ${esc(NOTICE_PATHS[type].toLowerCase())} notice starts from. Words in {{double braces}} are filled in from the incident:
      ${Object.keys(values).map((k) => `{{${k}}}`).join(' ')}</p>
      <textarea id="tpl" rows="12">${esc(t[type].body)}</textarea>
      <button class="btn ghost" type="button" id="saveTpl">Save as the standard wording</button></details>` : ''}
    <div class="row end">
      <button class="btn ghost" data-close>Cancel</button>
      <button class="btn primary" id="make">Create notice</button>
    </div>`);

  d.querySelector('#saveTpl')?.addEventListener('click', async () => {
    try {
      await setDoc(doc(db, 'rangers_config', 'notices'), { [type]: { body: d.querySelector('#tpl').value, updatedAt: Timestamp.now(), updatedBy: me.displayName } }, { merge: true });
      toast('Standard wording saved. It applies to the next notice you create.');
    } catch (e) {
      toast(friendlyError(e), true);
    }
  });
  d.querySelector('#make').addEventListener('click', async () => {
    const notice = {
      type,
      title: t[type].title,
      body: d.querySelector('#nb').value.trim(),
      date: values.date,
      dueDate: values.dueDate,
      name: values.name,
      mailingAddress: values.mailingAddress,
      createdAt: Timestamp.now(),
      by: { uid: me.uid, displayName: me.displayName },
    };
    try {
      await updateDoc(doc(db, 'rangers_incidents', inc.incidentId), {
        notices: arrayUnion(notice),
        statusHistory: arrayUnion({ status: inc.status, kind: 'note', at: Timestamp.now(), by: notice.by, note: `Notice created: ${NOTICE_PATHS[type]}, respond by ${values.dueDate}` }),
      });
      d.close();
      openNotice(inc, notice);
    } catch (e) {
      toast(friendlyError(e), true);
    }
  });
}
