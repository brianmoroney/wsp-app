# WSP Rangers — v2 Build Specification (supersedes v1)
**Project:** Damage-reporting & incident-workflow PWA for Waterside Pointe HOA Rangers
**Author:** Brian Moroney / Jarvis · **Date:** September 17, 2026
**Deployment:** New Netlify site → custom domain `rangers.wsphoa.com` (Brian creates the DNS record; point CNAME at the Netlify site, enable HTTPS in Netlify domain settings)
**Backend:** Existing Firebase project **wsp-parking** (shared with rvlot.wsphoa.com and the parking violation PWA). Source of truth: private GitHub repo (new repo `wsp-rangers`, or a `/rangers` site in the existing repo family) — Netlify auto-deploys on commit, matching the wsp-rvlot pipeline. Firestore/Storage rules live in the repo and are pasted into the Firebase console manually, same as today.

---

## 1. What this app is

A private tool for WSP Rangers to **report damage to gates and community resources, work each incident through a defined lifecycle, and notify the on-line team instantly**. It produces the Association's permanent, timestamped, litigation-grade incident record — continuous with the existing WSP-GC numbering — and feeds the damage-notice process (owner-account and third-party templates).

**Incident lifecycle (fixed status enum, in order):**
`Pending → Assigned → Investigating → Notice sent → Challenged → Complete`
(Challenged is a branch, not a required step: Notice sent → Complete directly when unchallenged.)

### Non-goals
- No telephony (Google Voice remains the phone layer).
- No resident-facing surface; sign-in wall only.
- No changes to rvlot/parking/violation collections or behavior. Shared users gain Ranger capabilities **additively** (see §4) — Rangers admin actions must never remove or alter a user's rvlot/parking access.

---

## 2. Stack & conventions (mirror the siblings)

- Single-file PWA (`index.html`), Firebase JS SDK via CDN, manifest + service worker, installable on iPhone Safari (Rangers' actual devices).
- Firebase Auth (existing accounts), Firestore, Firebase Storage, Netlify Functions for anything requiring secrets (Plate Recognizer, SMTP, SMS).
- **Read the wsp-rvlot repo first** and mirror: role-lookup convention, admin-panel UI patterns, SMTP function invocation, Plate Recognizer call shape, config injection, deploy config.
- Env vars: Firebase web config, `PLATE_RECOGNIZER_TOKEN`, SMTP creds (same values as siblings), plus SMS credentials per §7.

---

## 3. Data model (Firestore — all new collections prefixed `rangers_`)

### `rangers_roster/{uid}`
Keyed by Firebase Auth UID (same auth as rvlot).
```
displayName     string
address         string
mobile          string      // E.164; used for SMS notifications
email           string      // used for email notifications
memberStatus    string      // "active" | "deactivated" | "hold"   (roster membership)
presence        string      // "online" | "offline"                (notification eligibility)
presenceChangedAt timestamp
isRangerAdmin   boolean     // Rangers-module admin (independent of any rvlot admin flag)
notes           string      // admin-visible only
createdAt       timestamp
```
- **Notifications go to:** memberStatus == "active" AND presence == "online".
- Each Ranger may self-edit only `presence`/`presenceChangedAt` (rules enforce via `diff().affectedKeys()`); everything else is Rangers-admin only.
- Seed: Brian Moroney, Randy Marks, Kristine Rector, Patricia [last name], Clay Bloxom — active; Brian + Randy `isRangerAdmin: true`.

### `rangers_incidents/{docId}`
```
incidentId      string      // "WSP-GC-2026-0007" (gate damage) | "WSP-RD-2026-0001" (resource damage) | "WSP-RL-2026-0001" (ranger log/other)
series          string      // "GC" | "RD" | "RL"
resource        string      // "gate_east" | "gate_west" | "pool" | "clubhouse" | "playground" | "weight_room" | "boat_ramp" | "rv_lot" | "common_area" | "other"
locationDetail  string      // free text ("resident lane arm", "portico column")
type            string      // "arm_strike" | "vehicle_damage" | "vandalism" | "theft" | "wear_failure" | "other"
status          string      // "pending" | "assigned" | "investigating" | "notice_sent" | "challenged" | "complete"
statusHistory   array<map>  // [{ status, at (timestamp), by {uid, displayName}, note }] — append-only audit trail
occurredAt      timestamp   // event time (editable)
reportedBy      map         // { uid, displayName } — auto-stamped
reportedVia     string      // "gv_call" | "gv_text" | "in_person" | "camera" | "myq_alert" | "radar" | "other"
callerName      string
callerPhone     string
description     string
vehicle         map         // { plate, state, make, model, color, ocrRaw, ocrConfidence }
media           array<map>  // [{ path, kind: "image"|"video", uploadedBy, uploadedAt, note, source: "phone"|"dvr"|"radar"|"other" }]
assignedTo      map|null    // { uid, displayName, at }
noticePath      string      // "owner_account" | "third_party" | "none" | "pending"
noticeSentAt    timestamp
challenge       map|null    // { openedAt, summary, resolvedAt, outcome }
resolutionNotes string
createdAt       timestamp   // server timestamp; never editable
completedAt     timestamp
```
**Numbering:** `rangers_counters/{series}` with `next`; mint in a transaction. GC continues the existing gate-claim sequence (confirm current high-water mark, including the Aug 27 Mercedes and Aug 28 Mazda strikes, before seeding). RD (resource damage — pool, clubhouse, etc.) and RL start at 0001. **Migration:** import known historical incidents as `complete` so the record is whole from day one (including the pool vandalism case, as RD, with its GPD reference).

**Status transition permissions (enforced in UI; rules keep writes ranger-only + audit intact):**
- `pending → assigned`: any Ranger tapping **Assign to me**; Rangers-admin may assign anyone.
- `assigned → investigating`: assignee or admin.
- `investigating → notice_sent`: **Rangers-admin only** (notices are board actions).
- `notice_sent → challenged`: Rangers-admin only.
- `→ complete`: assignee or admin from notice_sent; admin from challenged.
- Reassignment / status rollback: Rangers-admin only. Every transition appends to `statusHistory` — the UI never overwrites history.

### `rangers_config/links` — reference links (as v1). `rangers_config/notify` — notification settings (SMS on/off, quiet hours override flag, from-address).

---

## 4. Users & the Rangers Admin Panel

Same Firebase Auth pool as rvlot; **Rangers admin manages Ranger membership, never auth accounts or rvlot roles.**

Admin panel (visible to `isRangerAdmin` only), mirroring the rvlot admin panel's UI patterns:
- **List** all roster members with memberStatus, presence, admin flag.
- **Add**: enter an email → if a matching Auth user exists (rvlot user), attach a roster doc to that UID; if not, create the Auth account via the same mechanism the rvlot admin panel uses, then create the roster doc. Fields: name, address, mobile, email, memberStatus, isRangerAdmin.
- **Edit**: all roster fields.
- **Delete**: deletes the `rangers_roster` doc only — **revokes Ranger access without touching the Auth account or any rvlot/parking data.** Confirm dialog states exactly that.

---

## 5. Pages (bottom tabs: **Board · Incidents · Report · Users · Reference**)

### Board (default)
- Presence tiles for active members: ONLINE (green) / OFFLINE (gray), time since change; tap your own tile to toggle; count in header; red banner when zero online.
- Below: **My open incidents** (assigned to me, not complete) and **Unassigned** (pending) lists.

### Incidents
- Kanban-style status filter chips: Pending · Assigned · Investigating · Notice sent · Challenged · Complete (badge counts). Default view: everything not complete, newest first.
- Row: incidentId, resource icon, type, one-liner, assignee avatar, age.
- **Detail view:** full record; media gallery (images inline, videos playable); status-appropriate action button (Assign to me / Start investigating / Mark notice sent [admin] / Log challenge [admin] / Complete); assignment control (admin sees full roster picker); statusHistory timeline rendered read-only; noticePath selector on gate/vehicle incidents.

### Report (the 30-second flow)
1. Resource (chips) → type (chips) → occurredAt (defaults now) → description.
2. Media: camera capture or library, multiple; client-side image compression (~1600px); videos uploaded as-is with a size warning above ~80 MB.
3. If a vehicle is involved: photo → Plate Recognizer prefill (plate/state/ocrRaw/confidence), Ranger confirms; make/model/color chips.
4. Save mints the ID in-transaction, sets status `pending`, fires notifications (§7). Confirmation screen shows the incidentId large, with "Do not discuss fault on scene — notices are handled by the board."

### Investigating tab (inside incident detail when status == investigating)
- **Evidence uploader** for DVR/camera-system exports: images and video clips, tagged `source: "dvr"`.
- **Frame-grab OCR for video:** video player with a scrubber and a **"Grab frame → read plate"** button — draws the current frame to a canvas, posts the JPEG to the existing Plate Recognizer snapshot function, writes results into `vehicle` (with confidence). This gives plate OCR *from video* without Plate Recognizer's Stream product or any server-side video processing.
- Investigation notes (appends to statusHistory as `note` entries), so findings are timestamped as they happen — this is the contemporaneous record that carried the Aug 27 matter.

### Users — the admin panel (§4). Hidden for non-admins.
### Reference — links list from `rangers_config/links`, admin-editable.

---

## 6. Storage

`rangers/incidents/{incidentId}/{timestamp}_{filename}` — images & video. Rules: ranger-only read/write. **Evidence handling:** never transcode or strip metadata from DVR uploads (originals are the litigation artifact); phone photos may be compressed client-side before upload. Note: video will push the project onto/behind the Blaze plan's paid storage tiers — at expected volume (a few clips per incident, a few incidents per month) cost is trivial, but set a Storage budget alert at $10/mo as a tripwire.

---

## 7. Notifications (the core new behavior)

**Trigger:** incident created (status `pending`). **Audience:** roster where memberStatus == "active" AND presence == "online". (If zero are online, notify ALL active members and flag "no one online" in the message.)

**Channels, both fired from a single Netlify Function (`notify-incident`) called by the client after a successful write:**
1. **Email** — existing O365 SMTP path. Subject: `[WSP-GC-2026-0008] Arm strike — West Gate — reported by Clay`. Body: summary + deep link.
2. **SMS** — via **Twilio** (recommended; see decision note below). Message: `WSP Rangers: [WSP-GC-2026-0008] Arm strike, West Gate. Tap to view/claim: https://rangers.wsphoa.com/#/i/WSP-GC-2026-0008`

**Deep link behavior:** `/#/i/{incidentId}` → auth check → incident detail → if status is `pending`, a prominent **Assign to me** button. First tap wins (transaction guards against two Rangers claiming simultaneously — second tapper sees "Assigned to Randy 40s ago").

**SMS transport decision (Brian to confirm):**
- **Twilio** (recommended): ~$1.15/mo number + ~$0.008/msg; requires account + **toll-free verification or A2P 10DLC registration** (one-time paperwork; toll-free verification is the lighter path for a 5-recipient internal alert use). Reliable, supports the deep link.
- **Carrier email-to-SMS gateways** (free): being sunset by major US carriers — do not build on them.
- **FCM Web Push** (free, no registration): excellent supplement once the PWA is installed to home screen (iOS 16.4+), and worth adding as a third channel in v2.1 — but Brian's requirement says text, so Twilio ships in v1 of this module.

Also send a notification on **assignment** (to the assignee if assigned by an admin) and on **challenge opened** (to admins). No notifications to residents/callers, ever.

---

## 8. Security rules (delta from v1 draft)

- `rangers_roster`: read = ranger; create/delete/edit = `isRangerAdmin` (checked from the caller's own roster doc); self-update limited to presence fields via `diff().affectedKeys()`.
- `rangers_incidents`: read/create/update = ranger; delete = admin; rules require `statusHistory` array to only grow (`request.resource.data.statusHistory.size() >= resource.data.statusHistory.size()`).
- `rangers_counters`, `rangers_config`: as v1 (config write = admin).
- Storage `rangers/**`: ranger-only.
- Helper: `isRangerAdmin()` reads the caller's `rangers_roster` doc — do **not** reuse any rvlot admin flag; the two admin sets are independent by design.

---

## 9. Acceptance checklist (v2 done means)

- [ ] rangers.wsphoa.com live behind sign-in; non-ranger auth user politely rejected.
- [ ] Report flow ≤30s on iPhone; media uploads (image + video) land in Storage under the incidentId.
- [ ] Full lifecycle walked: pending → assigned (self-claim via SMS deep link on a real phone) → investigating (DVR video uploaded, frame-grab OCR returns a plate) → notice_sent (admin) → challenged (admin) → complete; statusHistory shows every hop with actor + timestamp.
- [ ] Two devices tapping "Assign to me" simultaneously: exactly one wins.
- [ ] Notifications: email + SMS received by online members only; offline member receives nothing; zero-online fallback notifies everyone.
- [ ] Rangers admin panel: add existing rvlot user by email, edit, revoke — rvlot access verified untouched afterward.
- [ ] GC counter seeded past highest existing number; historical incidents imported (gate strikes + pool vandalism as RD).
- [ ] No edits to existing collections/rules outside `rangers_*` matches (diff the rules file).
- [ ] Storage budget alert configured.

---

## 10. v-next parking lot
FCM push channel · duty schedule/rotation · response-time & status-aging dashboard · one-tap notice generation merging incident data into the Word templates · GV call-log CSV reconciliation · myQ strike-alert parsing → auto-draft incident · plate → resident/tenant lookup against parking data (deliberate permissions decision required — deferred).

---

## 11. Handoff notes for Claude Code
1. Clone/read wsp-rvlot first; mirror its five conventions (roles, admin UI, SMTP call, Plate Recognizer call, deploy).
2. Ask Brian for: new repo location, Firebase web-app registration for Rangers, Twilio account SID/token + number (or the go-ahead to create one), highest existing WSP-GC number, Patricia's full name.
3. Build order: schema + rules → auth/roster/admin panel → report flow + numbering → incident lifecycle UI → notifications function → investigating/OCR frame-grab → migration import → checklist pass.
4. One PR/deploy per milestone; never refactor sibling apps in the same change.
