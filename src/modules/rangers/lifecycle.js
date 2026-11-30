// Applies a lifecycle action to an incident. Runs as a transaction so two phones tapping
// "Assign to me" at the same moment cannot both win, and history is appended, never rewritten.
import { doc, runTransaction, Timestamp } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { since } from '../../ui.js';
import { STATUSES } from './constants.js';
import { ACTIONS, changeFor } from './lifecycle-rules.js';

export async function applyAction(incidentId, action, me, payload = {}) {
  const ref = doc(db, 'rangers_incidents', incidentId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This incident no longer exists.');
    const inc = snap.data();
    const allowed = ACTIONS[action].from;
    if (allowed && !allowed.includes(inc.status)) {
      if (action === 'claim' && inc.assignedTo)
        throw new Error(`Already assigned to ${inc.assignedTo.displayName} ${since(inc.assignedTo.at)} ago.`);
      throw new Error(`This incident is now ${STATUSES[inc.status] || inc.status}. Someone else updated it; check the history.`);
    }
    const { patch, entry } = changeFor(inc, action, me, Timestamp.now(), payload);
    tx.update(ref, { ...patch, statusHistory: [...(inc.statusHistory || []), entry] });
  });
}
