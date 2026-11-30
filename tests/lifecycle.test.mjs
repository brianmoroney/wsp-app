// Run: node tests/lifecycle.test.mjs
import assert from 'node:assert/strict';
import { actionsFor, changeFor } from '../src/modules/rangers/lifecycle-rules.js';
const me = { uid: 'me', displayName: 'Me' }, now = 'NOW';
const inc = (status, assignee) => ({ status, assignedTo: assignee ? { uid: assignee } : null, statusHistory: [] });

// who can do what
assert.deepEqual(actionsFor(inc('pending'), 'me', false), ['claim', 'note']);
assert.deepEqual(actionsFor(inc('pending'), 'me', true), ['claim', 'assign', 'note', 'setStatus']);
assert.deepEqual(actionsFor(inc('assigned', 'me'), 'me', false), ['investigate', 'note']);
assert.deepEqual(actionsFor(inc('assigned', 'other'), 'me', false), ['note']);
assert.deepEqual(actionsFor(inc('investigating', 'me'), 'me', false), ['note']); // notices are admin-only
assert.deepEqual(actionsFor(inc('investigating', 'me'), 'me', true), ['notice', 'closeNoNotice', 'assign', 'note', 'setStatus']);
assert.deepEqual(actionsFor(inc('notice_sent', 'me'), 'me', false), ['complete', 'note']);
assert.deepEqual(actionsFor(inc('notice_sent', 'other'), 'me', false), ['note']);
assert.deepEqual(actionsFor(inc('challenged', 'me'), 'me', false), ['note']); // admin closes a challenge
assert.deepEqual(actionsFor(inc('challenged', 'me'), 'me', true), ['complete', 'note', 'setStatus']);
assert.deepEqual(actionsFor(inc('complete', 'me'), 'me', false), ['note']);

// what each action changes
let c = changeFor(inc('pending'), 'claim', me, now);
assert.equal(c.patch.status, 'assigned'); assert.deepEqual(c.patch.assignedTo, { uid: 'me', displayName: 'Me', at: now });
c = changeFor(inc('pending'), 'assign', me, now, { uid: 'x', displayName: 'X' });
assert.equal(c.patch.status, 'assigned'); assert.equal(c.entry.kind, undefined);
c = changeFor(inc('investigating', 'me'), 'assign', me, now, { uid: 'x', displayName: 'X' });
assert.equal(c.patch.status, 'investigating'); assert.equal(c.entry.kind, 'note'); // reassign keeps the status
c = changeFor(inc('investigating'), 'notice', me, now, { noticePath: 'third_party', note: 'Mailed' });
assert.equal(c.patch.status, 'notice_sent'); assert.equal(c.patch.noticeSentAt, now); assert.equal(c.entry.note, 'Demand to a third party. Mailed');
c = changeFor(inc('investigating'), 'closeNoNotice', me, now, { note: 'Wear' });
assert.equal(c.patch.status, 'complete'); assert.equal(c.patch.noticePath, 'none');
c = changeFor(inc('notice_sent'), 'challenge', me, now, { note: 'Disputes fault' });
assert.equal(c.patch.challenge.summary, 'Disputes fault'); assert.equal(c.patch.challenge.resolvedAt, null);
c = changeFor({ ...inc('challenged'), challenge: { openedAt: 'T', summary: 'S', resolvedAt: null, outcome: '' } }, 'complete', me, now, { note: 'Paid' });
assert.equal(c.patch.challenge.resolvedAt, now); assert.equal(c.patch.challenge.outcome, 'Paid'); assert.equal(c.patch.challenge.summary, 'S');
c = changeFor(inc('notice_sent'), 'complete', me, now, { note: 'Paid' });
assert.equal(c.patch.challenge, undefined); assert.equal(c.patch.completedAt, now);
c = changeFor(inc('assigned'), 'note', me, now, { note: 'Called owner' });
assert.deepEqual(c.patch, {}); assert.equal(c.entry.status, 'assigned'); assert.equal(c.entry.kind, 'note');
c = changeFor(inc('complete'), 'setStatus', me, now, { status: 'investigating', note: 'New video' });
assert.equal(c.patch.status, 'investigating'); assert.equal(c.patch.completedAt, null);
console.log('lifecycle: all checks passed');
