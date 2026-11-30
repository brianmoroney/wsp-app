// Notice wording and the merge that fills it in. No Firebase in here (tests/notice.test.mjs).
//
// The wording below is a STARTING DRAFT. It has not been reviewed by Association counsel.
// Admins can change it in the app (Create notice -> edit -> "Save as the standard wording"),
// which stores it in rangers_config/notices and replaces these defaults.

export const NOTICE_DEFAULTS = {
  owner_account: {
    title: 'Notice of Damage to Association Property',
    body: `Dear {{name}},

On {{occurredDate}}, Association property at the {{location}} was damaged{{vehicleClause}}. Association records connect the person or vehicle involved with your lot at {{lotAddress}}.

The Association holds the owner of a lot responsible for damage to Association property caused by the owner or by the owner's household, tenants, guests and invitees. The repair charge for this incident is {{amount}}, and it is being charged to your account.

Please pay {{amount}} by {{dueDate}}.

[How to pay: edit this line]

If you believe this notice reached you in error, or you want to dispute it, reply in writing by {{dueDate}} and include the reference number {{incidentId}}.{{policeClause}}

Sincerely,

Board of Directors
Waterside Pointe Homeowners Association, Inc.`,
  },
  third_party: {
    title: 'Demand for Payment: Damage to Association Property',
    body: `Dear {{name}},

On {{occurredDate}}, property of the Waterside Pointe Homeowners Association at the {{location}} was damaged{{vehicleClause}}. The Association's records, including video, identify you as the driver or the registered owner of that vehicle.

The Association requests payment of {{amount}} for the repair by {{dueDate}}.

[How to pay: edit this line]

If your insurance carrier will handle this, send the carrier's name, your policy number and the claim number by {{dueDate}}, with the reference number {{incidentId}}.{{policeClause}}

Sincerely,

Board of Directors
Waterside Pointe Homeowners Association, Inc.`,
  },
};

const longDate = (d) => d.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const money = (n) => (n || n === 0 ? '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');

// The values a notice can use. `inc` is the incident with dates already as Date objects.
// `today` and `daysToRespond` set the letter date and the deadline, which is always shown as a date.
export function noticeValues(inc, labels, today, daysToRespond) {
  const v = inc.vehicle;
  const vehicle = v ? [v.color, v.make, v.model].filter(Boolean).join(' ') : '';
  const plate = v?.plate ? `${v.state || ''} plate ${v.plate}`.trim() : '';
  const vehicleText = [vehicle, plate].filter(Boolean).join(', ');
  const due = new Date(today);
  due.setDate(due.getDate() + daysToRespond);
  const p = inc.party || {};
  const pol = inc.police || {};
  return {
    date: longDate(today),
    dueDate: longDate(due),
    incidentId: inc.incidentId,
    name: p.name || '',
    mailingAddress: p.mailingAddress || '',
    lotAddress: p.lotAddress || '',
    occurredDate: inc.occurredAt ? longDate(inc.occurredAt) : '',
    location: [labels.resource, inc.locationDetail].filter(Boolean).join(', '),
    vehicle: vehicleText,
    vehicleClause: vehicleText ? ` by a ${vehicleText}` : '',
    amount: money(inc.cost?.amount),
    policeReport: pol.reportNumber || '',
    policeClause: pol.reportNumber ? `\n\nA report was filed with ${pol.agency || 'the police'}, report number ${pol.reportNumber}.` : '',
  };
}

// Clauses are optional sentences; they may be empty. Everything else must have a value.
const OPTIONAL = new Set(['vehicleClause', 'policeClause']);

// Fills {{fields}}. A missing value is left as [FIELD NAME] so it stands out and is listed in `missing`.
export function fillNotice(body, values) {
  const missing = [];
  const text = body.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    const val = values[k];
    if (val) return val;
    if (OPTIONAL.has(k)) return '';
    if (!missing.includes(k)) missing.push(k);
    return `[${k.replace(/([A-Z])/g, ' $1').toUpperCase()}]`;
  });
  return { text, missing };
}
