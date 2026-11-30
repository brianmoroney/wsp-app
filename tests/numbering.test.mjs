// Run: node tests/numbering.test.mjs
import assert from 'node:assert/strict';
import { FIRST_NUMBER, formatIncidentId, seriesFor } from '../src/modules/rangers/constants.js';
assert.equal(FIRST_NUMBER, 100);
assert.equal(seriesFor('gate_west', 'arm_strike'), 'GC');
assert.equal(seriesFor('gate_east', 'other'), 'GC');
assert.equal(seriesFor('pool', 'vandalism'), 'RD');
assert.equal(seriesFor('clubhouse', 'theft'), 'RD');
assert.equal(seriesFor('common_area', 'other'), 'RL');
assert.equal(formatIncidentId('GC', 2026, 100), 'WSP-GC-2026-0100');
assert.equal(formatIncidentId('RD', 2027, 7), 'WSP-RD-2027-0007');
assert.equal(formatIncidentId('RL', 2026, 12345), 'WSP-RL-2026-12345');
console.log('numbering: all checks passed');
