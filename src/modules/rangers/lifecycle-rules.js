// Who may do what to an incident, and when. No Firebase in here, so it can be checked on its own
// (tests/lifecycle.test.mjs). firestore.rules backs up the admin-only steps on the server.
//
//   Pending -> Assigned -> Investigating -> Notice sent -> (Challenged ->) Complete

export const ACTIONS = {
  claim: { label: 'Assign to me', from: ['pending'] },
  assign: { label: 'Assign to…', from: ['pending', 'assigned', 'investigating'] },
  investigate: { label: 'Start investigating', from: ['assigned'] },
  notice: { label: 'Mark notice sent', from: ['investigating'] },
  closeNoNotice: { label: 'Close without a notice', from: ['investigating'] },
  challenge: { label: 'Log challenge', from: ['notice_sent'] },
  complete: { label: 'Complete', from: ['notice_sent', 'challenged'] },
  note: { label: 'Add note', from: null },
  setStatus: { label: 'Change status…', from: null },
};

export const NOTICE_PATHS = {
  owner_account: "Charged to the owner's account",
  third_party: 'Demand to a third party',
};

// The actions this person can take on this incident right now, most important first.
export function actionsFor(inc, uid, isAdmin) {
  const mine = inc.assignedTo?.uid === uid;
  const a = [];
  switch (inc.status) {
    case 'pending':
      a.push('claim');
      if (isAdmin) a.push('assign');
      break;
    case 'assigned':
      if (mine || isAdmin) a.push('investigate');
      if (isAdmin) a.push('assign');
      break;
    case 'investigating':
      if (isAdmin) a.push('notice', 'closeNoNotice', 'assign'); // notices are board actions
      break;
    case 'notice_sent':
      if (mine || isAdmin) a.push('complete');
      if (isAdmin) a.push('challenge');
      break;
    case 'challenged':
      if (isAdmin) a.push('complete');
      break;
  }
  a.push('note');
  if (isAdmin) a.push('setStatus'); // corrections and roll-backs
  return a;
}

// What an action changes. `now` is a timestamp, `me` is { uid, displayName }.
// Returns { patch, entry } where entry is the line added to the incident's history.
export function changeFor(inc, action, me, now, p = {}) {
  const note = (p.note || '').trim();
  const entry = (status, text, extra = {}) => ({ status, at: now, by: me, note: text, ...extra });
  switch (action) {
    case 'claim':
      return { patch: { status: 'assigned', assignedTo: { ...me, at: now } }, entry: entry('assigned', 'Took the incident') };
    case 'assign': {
      const status = inc.status === 'pending' ? 'assigned' : inc.status;
      return {
        patch: { status, assignedTo: { uid: p.uid, displayName: p.displayName, at: now } },
        entry: entry(status, `Assigned to ${p.displayName}`, status === inc.status ? { kind: 'note' } : {}),
      };
    }
    case 'investigate':
      return { patch: { status: 'investigating' }, entry: entry('investigating', note) };
    case 'notice':
      return {
        patch: { status: 'notice_sent', noticePath: p.noticePath, noticeSentAt: now },
        entry: entry('notice_sent', [NOTICE_PATHS[p.noticePath], note].filter(Boolean).join('. ')),
      };
    case 'closeNoNotice':
      return {
        patch: { status: 'complete', noticePath: 'none', completedAt: now, resolutionNotes: note },
        entry: entry('complete', 'Closed without a notice. ' + note),
      };
    case 'challenge':
      return {
        patch: { status: 'challenged', challenge: { openedAt: now, summary: note, resolvedAt: null, outcome: '' } },
        entry: entry('challenged', note),
      };
    case 'complete':
      return {
        patch: {
          status: 'complete',
          completedAt: now,
          resolutionNotes: note,
          ...(inc.challenge ? { challenge: { ...inc.challenge, resolvedAt: now, outcome: note } } : {}),
        },
        entry: entry('complete', note),
      };
    case 'note':
      return { patch: {}, entry: entry(inc.status, note, { kind: 'note' }) };
    case 'setStatus':
      return {
        patch: { status: p.status, ...(p.status !== 'complete' ? { completedAt: null } : { completedAt: now }) },
        entry: entry(p.status, 'Status changed by an admin. ' + note),
      };
    default:
      throw new Error('Unknown action: ' + action);
  }
}
