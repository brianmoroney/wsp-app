// Run: node tests/notice.test.mjs
import assert from 'node:assert/strict';
import { fillNotice, NOTICE_DEFAULTS, noticeValues } from '../src/modules/rangers/notice-template.js';
const today = new Date(2026, 10, 30); // Nov 30, 2026
const full = {
  incidentId: 'WSP-GC-2026-0100', occurredAt: new Date(2026, 10, 29, 14, 5), locationDetail: 'exit arm',
  vehicle: { plate: 'ABC123', state: 'FL', make: 'Ford', model: 'F-150', color: 'White' },
  party: { name: 'Pat Example', mailingAddress: '1 Main St', lotAddress: '2 Lake Dr' },
  police: { reportNumber: '26-1234', agency: 'Groveland Police Department' }, cost: { amount: 1200 },
};
let v = noticeValues(full, { resource: 'West Gate' }, today, 14);
assert.equal(v.date, 'Monday, November 30, 2026');
assert.equal(v.dueDate, 'Monday, December 14, 2026');        // a date, never a day count
assert.equal(v.occurredDate, 'Sunday, November 29, 2026');
assert.equal(v.location, 'West Gate, exit arm');
assert.equal(v.amount, '$1,200.00');
assert.equal(v.vehicleClause, ' by a White Ford F-150, FL plate ABC123');
for (const type of ['owner_account', 'third_party']) {
  const { text, missing } = fillNotice(NOTICE_DEFAULTS[type].body, v);
  assert.deepEqual(missing, [], type);
  assert.ok(!text.includes('{{'), type);
  assert.ok(text.includes('report number 26-1234'), type);
  assert.ok(text.includes('$1,200.00') && text.includes('December 14, 2026') && text.includes('WSP-GC-2026-0100'), type);
}
// month rollover
assert.equal(noticeValues(full, { resource: 'X' }, new Date(2026, 11, 28), 14).dueDate, 'Monday, January 11, 2027');
// nothing filled in: required fields are flagged, optional sentences disappear
v = noticeValues({ incidentId: 'WSP-RD-2026-0100', occurredAt: null }, { resource: 'Pool' }, today, 14);
const r = fillNotice(NOTICE_DEFAULTS.owner_account.body, v);
assert.deepEqual(r.missing.sort(), ['amount', 'lotAddress', 'name', 'occurredDate']);
assert.ok(r.text.includes('[NAME]') && r.text.includes('[AMOUNT]') && r.text.includes('[LOT ADDRESS]'));
assert.ok(!r.text.includes('report number') && r.text.includes('was damaged. Association records'));
console.log('notice: all checks passed');
