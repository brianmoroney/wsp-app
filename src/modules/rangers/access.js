// Decides whether the signed-in person is a Ranger, and finishes joining the roster when they
// have been invited. Kept small because the shell loads it for everyone.
//
// Result:
//   null                                  not a Ranger; the module is not shown
//   { state: 'verify' }                   invited (or a listed owner) but the email is not confirmed yet
//   { state: 'inactive', status }         on the roster but on hold or deactivated
//   { state: 'ok', roster, isAdmin }      active Ranger
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../../firebase.js';
import { normEmail } from '../../ui.js';

// rangers_config/access.adminEmails is set once in the Firebase console. People listed there are
// always Rangers admins, which is how the first admin gets in. See README, "First-time setup".
async function isOwner(email) {
  try {
    const snap = await getDoc(doc(db, 'rangers_config', 'access'));
    return snap.exists() && (snap.data().adminEmails || []).map(normEmail).includes(email);
  } catch {
    return false;
  }
}

export async function rangersAccess(user) {
  const email = normEmail(user.email);
  const rosterRef = doc(db, 'rangers_roster', user.uid);
  const owner = await isOwner(email);
  let snap = await getDoc(rosterRef);

  if (!snap.exists()) {
    const inviteRef = doc(db, 'rangers_invites', email);
    const invite = await getDoc(inviteRef).catch(() => null);
    const hasInvite = !!invite && invite.exists();
    if (!hasInvite && !owner) return null;
    if (!user.emailVerified) return { state: 'verify' };

    const base = { email, presence: 'offline', presenceChangedAt: serverTimestamp(), createdAt: serverTimestamp() };
    const batch = writeBatch(db);
    if (hasInvite) {
      const i = invite.data();
      batch.set(rosterRef, {
        ...base,
        displayName: i.displayName || email,
        address: i.address || '',
        mobile: i.mobile || '',
        memberStatus: i.memberStatus || 'active',
        isRangerAdmin: i.isRangerAdmin === true,
      });
      batch.delete(inviteRef);
    } else {
      batch.set(rosterRef, {
        ...base,
        displayName: user.displayName || email.split('@')[0],
        address: '',
        mobile: '',
        memberStatus: 'active',
        isRangerAdmin: true,
      });
    }
    await batch.commit();
    snap = await getDoc(rosterRef);
  }

  const roster = snap.data();
  if (roster.memberStatus !== 'active' && !owner) return { state: 'inactive', status: roster.memberStatus };
  return { state: 'ok', roster, isAdmin: roster.isRangerAdmin === true || owner };
}
