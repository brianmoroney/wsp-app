# WSP App

The single Waterside Pointe HOA app for board and volunteer tools. It will live at
https://app.wsphoa.com (Netlify site `wsp-app`, auto-deploys from `main`). Each tool is a
module inside one sign-in. Rangers is the first module; Compliance, Parking, RV Lot and
Irrigation move in afterwards, one at a time. Until a tool is moved, it keeps running at its
own address (rvlot.wsphoa.com, parking.wsphoa.com).

Backend: the existing Firebase project `wsp-parking`, shared with every other WSP app. One
user base, one set of rules.

## What lives here
| Path | What it is | Where it takes effect |
|---|---|---|
| `index.html`, `src/` | The app. `src/main.js` is the shell (sign-in, home, tabs); each tool is a folder under `src/modules/` | Netlify, automatically on commit to `main` |
| `firestore.rules` | Database security rules for ALL WSP apps: CANONICAL | Manually: paste the whole file into Firebase console -> Firestore -> Rules -> Publish |
| `storage.rules` | Storage security rules for ALL WSP apps: CANONICAL | Manually: paste the whole file into Firebase console -> Storage -> Rules -> Publish. The first publish asks to let Storage read Firestore; accept it |
| `netlify.toml` | Build settings (Netlify reads this; nothing to configure by hand) | Netlify |
| `tests/rules.test.mjs` | Checks for the Rangers database rules | Run by hand, see below |
| `tests/numbering.test.mjs` | Checks for incident numbering | `node tests/numbering.test.mjs` |
| `docs/` | Build specs | Reference |

## Rules protocol (same as wsp-rvlot, now owned here)
- This repo's `firestore.rules` is the single source of truth for the whole Firebase project.
  It starts as an exact copy of the wsp-rvlot file, plus a Rangers section at the end.
- Full-paste only. Never paste one module's rules into the console on their own.
- After this file is published, change rules here, not in wsp-rvlot.

## One-time setup
1. **Netlify**: Add new site -> Import from GitHub -> `brianmoroney/wsp-app`. Accept the
   detected settings. Then Domain management -> add `app.wsphoa.com`.
2. **GoDaddy DNS**: add a CNAME record, name `app`, value = the Netlify site address
   (`<site-name>.netlify.app`). Netlify issues the HTTPS certificate on its own.
3. **Firebase console -> Firestore -> Rules**: paste `firestore.rules` from this repo, Publish.
4. **First Rangers admin**: Firebase console -> Firestore -> Start collection `rangers_config`,
   document ID `access`, one field `adminEmails` of type array, containing the sign-in email
   of each person who should always be a Rangers admin (lowercase).
   Only list emails that ALREADY have an account in the RV Lot or Parking app.
   Those people then sign in at app.wsphoa.com, confirm their email when asked, and land on
   the roster as admins. Everyone else is added from the Users tab.

## How people get Rangers access
- A Rangers admin opens Rangers -> Users -> Add Ranger and enters name, email and mobile.
- The person gets an email with a link. They sign in with that email (same password as the
  other WSP apps, or Create account if they have none) and confirm their email once.
- They then appear on the roster. Revoking removes the roster entry only; the sign-in account
  and any RV Lot or Parking access are untouched.
- Rangers admins are separate from RV Lot and Parking admins on purpose.

## Decisions on record (Nov 30, 2026)
- Rangers is built as a module of this app, not as a standalone site at rangers.wsphoa.com.
- Order: shell + Rangers first, Compliance after.
- Text alerts go through Brevo (already used for email), not Twilio. Toll-free registration is
  in progress; email alerts work in the meantime.
- Incident numbering in this platform starts at 100, for every series: `WSP-GC-` gate damage, `WSP-RD-` damage to other resources, `WSP-RL-` Ranger log. The series is chosen from where and what was reported.
- Plate reading from a photo is not in the report flow yet; plates are typed. It arrives with milestone 5.
- Roster seed: Brian Moroney, Randy Marks, Kristine Rector, Patricia Barrette, Clay Bloxom.

## Rangers milestones
1. Shell, sign-in, roster, on-line Board, Users admin panel  (built)
2. Report flow with photos and video, incident numbering, Incidents list and read-only detail  (built)
3. Incident lifecycle: assign, investigate, notice, challenge, complete, notes  (built)
   Also built: person involved, police report number, insurance and repair cost on each incident; a printable incident report; notice creation with editable standard wording (`src/modules/rangers/notice-template.js` holds the starting draft, which counsel has NOT reviewed)
4. Alerts (email + Brevo text) with tap-to-claim links
5. Investigation evidence and plate reading from video
6. Import of past incidents, then the acceptance checklist in `docs/WSP_Rangers_v2_Spec.md`

## Working on the code
```
npm install
npm run dev      # local preview
npm run build    # what Netlify runs
```

## Checking the rules
`tests/rules.test.mjs` exercises the Rangers rules against Firebase's local emulator (needs Java):
```
npm install --no-save firebase-tools @firebase/rules-unit-testing
npx firebase emulators:exec --only firestore --project demo-wsp "node tests/rules.test.mjs"
```
