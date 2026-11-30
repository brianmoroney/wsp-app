// Fixed lists and the incident-numbering rules for Rangers. No Firebase in here, so it can be
// checked on its own (tests/numbering.test.mjs).

export const RESOURCES = {
  gate_east: 'East Gate',
  gate_west: 'West Gate',
  pool: 'Pool',
  clubhouse: 'Clubhouse',
  playground: 'Playground',
  weight_room: 'Weight room',
  boat_ramp: 'Boat ramp',
  rv_lot: 'RV lot',
  common_area: 'Common area',
  other: 'Other',
};

export const TYPES = {
  arm_strike: 'Arm strike',
  vehicle_damage: 'Vehicle damage',
  vandalism: 'Vandalism',
  theft: 'Theft',
  wear_failure: 'Wear / failure',
  other: 'Other',
};

export const VIA = {
  in_person: 'Seen in person',
  gv_call: 'Call to the gate line',
  gv_text: 'Text to the gate line',
  camera: 'Camera',
  myq_alert: 'myQ alert',
  radar: 'Radar sign',
  other: 'Other',
};

// In lifecycle order.
export const STATUSES = {
  pending: 'Pending',
  assigned: 'Assigned',
  investigating: 'Investigating',
  notice_sent: 'Notice sent',
  challenged: 'Challenged',
  complete: 'Complete',
};

export const SERIES = {
  GC: 'Gate damage',
  RD: 'Resource damage',
  RL: 'Ranger log',
};

// Board decision, Nov 30 2026: numbering in this platform starts at 100.
// firestore.rules has the same number (first counter write must be FIRST_NUMBER + 1).
export const FIRST_NUMBER = 100;

// Which numbering series an incident belongs to:
//   anything at a gate            -> GC (gate damage)
//   damage/theft somewhere else   -> RD (resource damage)
//   "Other" somewhere else        -> RL (ranger log)
export function seriesFor(resource, type) {
  if (resource === 'gate_east' || resource === 'gate_west') return 'GC';
  return type === 'other' ? 'RL' : 'RD';
}

// WSP-GC-2026-0100
export function formatIncidentId(series, year, number) {
  return `WSP-${series}-${year}-${String(number).padStart(4, '0')}`;
}
