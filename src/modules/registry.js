// Every module in the unified app is listed here.
// `access` is a small, always-loaded check that decides whether the signed-in person sees the module.
// `load` pulls the module's screens only when it is opened, so a phone downloads only what it uses.
import { rangersAccess } from './rangers/access.js';

export const MODULES = [
  {
    id: 'rangers',
    name: 'Rangers',
    blurb: 'Report damage, track incidents, see who is on-line',
    access: rangersAccess,
    tabs: (a) => [
      { id: 'board', label: 'Board' },
      { id: 'incidents', label: 'Incidents' },
      { id: 'report', label: 'Report' },
      ...(a.isAdmin ? [{ id: 'users', label: 'Users' }] : []),
    ],
    load: () => import('./rangers/index.js'),
  },
];

// Apps that have not been moved into this one yet. They keep running at their own addresses.
export const LEGACY = [
  { name: 'RV Lot', blurb: 'Storage lot portal', url: 'https://rvlot.wsphoa.com' },
  { name: 'Parking', blurb: 'Parking reports', url: 'https://parking.wsphoa.com' },
];
