# Progress

Append-only log, newest phase at the bottom.

## Phase 1 — Foundation — ✅ complete (2026-09-28)

**What works**
- Next.js 16 (App Router, TS strict), Tailwind 4, shadcn/ui, lucide.
- Prisma 7 schema covering the whole §13 data model (+ `PayRules`, `RateLimit`, `PinAttempt`, `ScheduleConflict`), first migration applied to dev and test DBs. Partial unique index for one active pickup claim per shift is in the migration.
- Better Auth: email/password + magic link (hashed, single-use, 15 min), public sign-up disabled, rate-limited.
- Multi-tenant data-access layer `tenantDb(businessId)` (src/server/db/tenant.ts) + ESLint rule banning the raw client elsewhere.
- Business context (`requireBusinessPage` / `requireBusinessAction`), pure permission rules (`src/lib/permissions.ts`) incl. "nobody edits own time", rank rule, self-approval setting.
- App shell: `/b/[businessId]` with mobile bottom tab bar (Schedule, Clock, Requests, Messages, More) and desktop side nav; business switcher; 404 for non-members.
- i18n (next-intl) — English complete, fr-CA/ja catalogues with fallback.
- Dev email fallback: `EmailLog` + console + `/dev/emails` viewer; React Email templates.
- Seed (`npm run db:seed`): platform admin, 2 businesses, 3 locations, all roles, 12 people (one in both businesses) with profiles, PINs and wages.

**Tests**
- Unit (39): permissions allowed/denied, crypto (RFC 4231 HMAC vector, per-membership PIN digest), DAL↔schema sync, i18n catalogue keys.
- Integration (16): tenant isolation — reads, writes, cross-business references, nested writes, Business/User discovery, auth tables, transactions.
- E2E (8 × mobile 375 px + desktop): sign-in redirect, wrong password, dashboard + nav, owner nav, 404 across businesses, multi-business switcher, magic-link via dev email, no account enumeration.

**Known issues / notes**
- Pages other than Home/More are empty-state placeholders until their phase.
- The Neon database is remote; integration + e2e suites take ~1–2 minutes mostly due to latency.
- `next dev` logs "The destination stream closed early" when Playwright navigates away mid-stream; harmless.

**Next:** Phase 2 — Onboarding (platform admin, create business, invitations with bounce handling, profile completion, PIN setup, roles & permissions UI).

## Phase 2 — Onboarding — ✅ complete (2026-09-28)

**What works**
- Platform admin (`/admin`): list businesses, create business + invite owner (country/province/timezone/currency; roles and pay-rule presets seeded), suspend/reactivate, subscription status, resend owner invite.
- Invitations: random token stored SHA-256 hashed, single-use (conditional update), 7-day expiry, resend (new token, old link dies), revoke, rate-limited. Rank rules on who can invite to which role; wage only with `wages.edit`.
- Delivery tracking: `/api/webhooks/resend` (Svix-verified) writes delivered/bounced/complained onto EmailLog + Invitation; "Delivery failed" state with one-click *Edit address & resend*; dashboard warning while any invitation is bounced or unaccepted > 72 h. Dev emails page can simulate each event.
- Accept flow `/invite/[token]`: new account with own password or magic link; existing account signs in then accepts (adds the business); wrong-account and expired/revoked/used states.
- Profile completion gate (phone with country code, DOB, address, emergency contact, 4–6 digit PIN twice) — PIN stored as per-membership HMAC-SHA256.
- PIN: change from Account (password or fresh magic-link session), manager reset → employee sets a new one.
- Owner setup wizard: first location + geofence (lat/lng, use my position, radius, mode), pay period, pay rules pre-filled from province preset with mandatory responsibility confirmation, roles review.
- People: members list, member detail (private fields only with `employees.edit`), change role, reset PIN, deactivate (access revoked now; separate payroll end date) / reactivate.
- Settings → Roles & permissions: create/edit/delete custom roles, rank, permission toggles, Owner role locked.

**Tests**: unit 63, integration 45 (invitations incl. single-use/expiry/revoke/bounce/resend, role & rank rules allowed+denied, deactivation/sessions, PIN HMAC/change/reset), e2e 27 on mobile 375 px + desktop (admin → owner → wizard; invite → bounce → fix → magic-link accept → profile; existing user accepts second business; roles UI; employee 404s; PIN change).

**Known issues / notes**
- Profile photo not implemented yet (optional; planned with file storage in Phase 8).
- Map pin for geofence comes in Phase 3.

**Next:** Phase 3 — Locations, positions & wages (settings screens, geofence picker + test tool, wage history).

## Phase 3 — Locations, positions & wages — ✅ complete (2026-09-28)

**What works**
- Settings → Business: business info (name, timezone, currency, minor age threshold, payroll burden % + note, directory visibility), request rules (self-approval, escalation, notice, approval per request type), time clock rules (modes, early clock-in, unscheduled, rounding with legal-risk warning, tolerance, max shift hours, clock skew, work-day start).
- Settings → Locations: list/create/edit/archive (never the last one), timezone, temporary flag, geofence mode/centre/radius with Leaflet map picker, "Use my current position", and the 10-reading **Test geofence** tool with a recommended radius.
- Settings → Positions: create/edit/archive, colour, minimum age.
- People → person: edit locations & positions; wage history (self, or `wages.view`); add wage (hourly per position or general, or salary) with effective date, guarded against approved pay periods; Account → My pay.
- Pure libs: haversine distance + geofence recommendation (`src/lib/geo.ts`), wage resolution (`src/lib/wages.ts`).

**Tests**: unit 82, integration 63, e2e 37 (+1 skipped by design) on mobile + desktop.

**Known issues / notes**
- Map tiles come from OpenStreetMap at runtime (optional; everything works without them).
- Location switcher (§5.2) is built with the schedule in Phase 4.

**Next:** Phase 4 — Scheduling (shifts, open shifts, draft/publish, templates, copy week, persistent warnings, Scheduled wages, .ics feed).

## Phase 4 — Scheduling — ✅ complete (2026-09-28)

**What works**
- Schedule: week navigation; desktop grid employees × days with an Open shifts row and drag & drop (move day/person, keeps local times); mobile day list with day tabs; location switcher (single by default, All locations adds a location label; remembered; hidden with one location; location required when "All" is selected).
- Shift editor: date/start/end (overnight aware)/planned break/location/position/employee or open/notes/off-site geofence override (off or custom centre + radius); templates; live warnings at assignment.
- Persistent warnings (§5.1): unavailable, approved time off, overlap, overtime risk (day/week), short rest, split-shift span, below minimum age — shown in the editor, on the shift (draft and published), in the publish dialog listing every warning of the week, and on the manager dashboard while the shift is in the future.
- Draft vs published; publish week (only staff whose own shifts changed are notified); edits/deletes of published shifts queue batched before → after notifications (10-min debounce, one message per person per week, flushed every minute in-process; email via dev fallback).
- Copy last week (DST-correct, idempotent), shift templates.
- Scheduled wages per day and week for `wages.view`, with Est. loaded cost + tooltip when burden % is set.
- Statutory holidays shown on the grid/day list.
- Employees: My shifts, read-only team schedule (published only, no wages, no warnings), private per-user .ics feed (rotatable).
- Dashboard: next shift card; upcoming shifts with warnings (managers).

**Tests**: unit 105, integration 84 (incl. 50-employee week load < 2 s), e2e 46 (+2 skipped by design) on mobile + desktop.

**Known issues / notes**
- The in-app notification bell and email preferences UI arrive in Phase 8 (the rows and emails already exist).
- Availability and time-off data sources arrive with Phase 5; the warnings already read them.

**Next:** Phase 5 — Requests (shared eligibility predicate, time off, blackout dates, availability, drop/pickup/swap with concurrency test, approvals, published-shift re-check).

## Phase 5 — Requests — ✅ complete (2026-09-28)

**What works**
- Shared eligibility predicate `isEligibleFor` (src/lib/eligibility.ts) used by pickup, swap and (informationally) direct assignment: position, location/scope_all, minimum age, overlap, approved time off.
- Time off: full or partial day, configurable types, blackout dates block at submission with the reason (and are listed on the form), minimum notice (not for sick), cancel while pending, approve/deny with note; self-approval by setting (audited SELF_APPROVED, rules re-checked); Escalated flag when self-approval is off.
- Blackout dates settings (business-wide or per location, `blackout.manage`).
- Availability: weekly set with effective-from; approval per business setting.
- Drop / pickup / swap with per-type approval settings; original employee stays responsible until approved; conditional-update claim + partial unique index per claim round; **ten-simultaneous-claims test passes with exactly one winner, in both approval modes**.
- §6.4: approving time off or availability re-checks published future shifts → SCHEDULE_CONFLICT cards on the dashboard with Reassign / Make open / Keep anyway.
- UI: Requests page (My requests, Available shifts, Approvals), Drop/Swap on My shifts with eligible swap candidates, dashboard request counts.

**Tests**: unit 124, integration 90 (incl. concurrency), e2e 52 (+4 skipped by design) on mobile + desktop.

**Known issues / notes**
- Request notifications are in-app rows only until the Phase 8 bell/preferences UI.

**Next:** Phase 6 — Time clock (punches, breaks, geofence check, offline queue, kiosk devices, missing-punch flow, corrections + audit).

## Phase 6 — Time clock — ✅ complete (2026-09-28)

**What works**
- Personal clock (`/b/…/clock`): PIN-confirmed clock in / start & end break / clock out; server-side geofence (haversine; required / warn / off; poor accuracy accepted + GEO_UNCERTAIN; shift override → OFFSITE; kiosk skips GPS); position and accuracy stored on every punch; early clock-in window, unscheduled (flag or refuse), LATE / EARLY_LEAVE; rounding (none by default) with raw times kept.
- PIN: per-membership HMAC-SHA256, 5 wrong attempts → 5-minute lock, all attempts logged.
- Offline punches: queued on the device with device time + last GPS fix, synced on reconnect, OFFLINE_QUEUED with device and server time; rejected beyond `maxClockSkewMinutes`.
- Missing clock-out: never closed automatically; flagged after `maxShiftHours`, excluded from "working now", employee and managers notified; next clock-in asks for the previous finish time (a correction request, not a punch). Clock-out with no clock-in → MISSING_CLOCK_IN.
- Corrections (§7.4): managers edit (reason mandatory, immutable before/after audit), add missing entries, confirm flags; employees request corrections and can see each entry's history; nobody can edit their own time (owner included).
- Time review page: working now, Unresolved time queue (blocking flags first), correction requests, add entry.
- Kiosk devices: own identity (hashed token bound to business + location), enrol signs the manager out, staff names + punch only, manager PIN to exit (revokes), Settings → Kiosk devices with last-seen and revoke.
- Multi-business: `/clock` defaults to the soonest shift's business, switcher on the clock page, "All my hours" across businesses for the user only; isolation test proves one business can't discover the other.
- Seed: entries carrying MISSING_CLOCK_OUT, MISSING_CLOCK_IN, OFFLINE_QUEUED, GEO_UNCERTAIN, GEO_OUTSIDE, OFFSITE, UNSCHEDULED, LATE, EARLY_LEAVE (BREAK_MISSED arrives with Phase 7a).

**Known issues / notes**
- Offline shell (service worker) is Phase 9; the punch queue works whenever the page is open.

**Next:** Phase 7a — §7.6 and §7.7 as pure, tested functions with no UI. Every §7.6.9 test must pass before 7b.

## Phase 7a — Pay rules & time-entry flags as pure functions — ✅ complete (2026-09-28)

**What works** (`src/lib/pay/*`, no UI)
- Work-day and pay-period assignment (§7.6.1), worked time from actual break punches (§7.6.3), BreakRule violations, overtime allocation with the mandatory order of operations (§7.6.2), statutory-holiday premium and average-day entitlement with the inputs shown and override (§7.6.4), vacation accrual (§7.6.5), minimum daily pay (§7.6.6), salaried staff, approval gate with Owner "approve with exceptions" (§7.6.7).
- §7.7 flag vocabulary and blocking set (`src/lib/time-flags.ts`); BREAK_MISSED now raised at clock-out/after edits with explicit "taken, add it" / "missed, pay it" resolutions.
- Presets now carry the average-day formula: CA-ON fixed ÷20 over 28 days, CA-BC ÷ days worked over 30 days.

**§7.6.9 required tests — all passing, expected values in `tests/unit/pay-rules.test.ts`** (51 tests):
- 12-hour day inside a 46-hour week: BC rules → 40 h regular + 6 h daily OT + **0 h weekly OT**, $980.00; Ontario rules → 44 h + 2 h weekly OT, $940.00; 13-h day pays the 13th hour ×2 once.
- Entry 21:00 Sun → 02:10 Mon: 5 h 10 m wholly in the Oct 5–18 period ($103.33), nothing in the next.
- DST: 21:00 → 05:00 across fall-back = 9 h; across spring-forward = 7 h.
- Midnight with workDayStart 04:00: a 01:00 clock-in joins the previous work-day (9 h → 1 h daily OT); with 00:00 it doesn't.
- Holiday worked eligible ($240 premium), worked ineligible (premium still paid), not worked eligible ($3,200 ÷ 20 = $160), not worked ineligible (inputs show 22 days employed < 30), override, formula not configured → blocked.
- Vacation accrual: 4% × $980.00 = $39.20.
- Approval blocked by each of MISSING_CLOCK_OUT, MISSING_CLOCK_IN, BREAK_MISSED, OFFLINE_QUEUED in turn; Owner-with-exceptions allowed; non-blocking flags never block.

**Tests**: unit + integration 304 passing.

### Blocked (§7.6 leaves these open — the app refuses to calculate rather than guess; owner decision needed)
1. **Weekly overtime with semi-monthly or monthly pay periods** — the spec doesn't define which 7-day week applies when weeks straddle periods, nor how a straddling week is paid. Such timesheets report `WEEK_UNDEFINED` and can't be approved. (Weekly and bi-weekly periods are fine.) Decide: work-week start day, and whether a straddling week's overtime is paid in the period where the week ends.
2. **Overtime in a week with more than one hourly rate** (position-specific wages) — the spec doesn't say which rate overtime is paid at (rate of the hour worked, a weighted average "regular rate", or the higher rate). Reported as `MIXED_RATE_OVERTIME`; can't be approved. Weeks with one rate, or with no overtime, are unaffected.
3. **`BreakRule.paidWhenNotTaken`** — stored but has no effect: the spec says the manager resolves a missed break as "taken, add it" or "missed, pay it", and doesn't say what the setting changes (a premium? a default resolution?). Decide its meaning before relying on it.
4. **Average day's pay formula** — not blocked in code but owner-configured on purpose (divisor: days worked or a fixed number; straight-time wages in the lookback window). Businesses outside CA-ON / CA-BC get `AVERAGE_DAY_NOT_CONFIGURED` until they set it.

### Needs a human look (interpretations, not guesses — see DECISIONS.md)
- Pay-period membership follows the work-day (a 01:00 Monday clock-in with workDayStart 04:00 belongs to the period containing Sunday).
- Holiday premium = hours × rate × multiplier **in addition** to normal pay (so ×1.5 means 2.5× total for those hours), and doesn't require eligibility.

**Next:** Phase 7b — pay periods, timesheet screens, approval gate UI, locking, CSV export, Pay rules screen, reports, dashboards.

## Phase 7b — Pay periods, timesheets, approval, CSV, reports, dashboards — ✅ complete (2026-09-28)

**What works**
- Pay rules screen (`payrules.manage`, §7.6.8): responsibility statement at the top; overtime tiers, minimum daily pay, split-shift span, vacation %, work-day start, break rules, holiday eligibility test and the average-day formula.
- Holidays screen (`holidays.manage`): provincial presets for any year, add/delete; holidays on the schedule grid (Phase 4) and as their own CSV columns.
- Timesheets: period navigation; per-person worked/regular/overtime/breaks/top-up/holiday lines/estimated gross/vacation accrued & balance; blocking flags linked to Time review; blocked-calculation reasons shown; approve (period must have ended, nobody still clocked in), Owner "approve with exceptions" (each flag audited individually), Final timesheet for leavers, Owner reopen; approval locks entries and stores a snapshot; vacation accrual rows; holiday entitlement records with inputs; per-person override with reason.
- Payroll CSV export (audited, rate-limited, formula-injection safe).
- Reports (`reports.view`): hours by employee, wages by day/location/position, attendance (late, early leave, missing punches, no-shows), time off, holiday entitlements — each exportable to CSV.
- Dashboards: manager — who's working now, who's late, Unresolved time (blocking count), this week's Scheduled wages, requests, conflicts, schedule warnings, invitation warnings; employee — next shift, clock shortcut, My timesheet, requests.
- Deactivated staff remain on timesheets/reports/exports for periods they worked (§11).

**Tests**: unit + integration 328, e2e 70 (+8 skipped by design) on mobile 375 px + desktop.

**Blocked**: unchanged — see Phase 7a's "Blocked" list (weekly overtime under semi-monthly/monthly periods; mixed-rate overtime; `paidWhenNotTaken` meaning; average-day formula is owner-configured).

**Next:** Phase 8 — Messaging (DMs, groups, announcements, unread counts, notification bell + batching, preferences).

## Phase 8 — Messaging — ✅ complete (2026-09-28)

**What works**
- Direct messages (reused per pair), group chats, optional auto-groups per location/position synced from assignments; mute; leave group.
- Image attachments (≤ 5 MB, content-sniffed PNG/JPEG/GIF/WebP) behind a storage interface (local disk / S3-compatible), served only to conversation members.
- Announcements to everyone / a location / a role / a position (`messages.broadcast`), optional read confirmation, read receipts for senders.
- Unread counts on the Messages tab (polled every 10 s), thread polling every 5 s; notification bell (always on) with mark-all-read.
- Notification batching from Phase 4 plus immediate notifications for requests, announcements, time edits and approvals; per-type email opt-out on Account.
- Seed: a DM, a "Kitchen crew" group and an announcement requiring confirmation.

**Tests**: unit + integration 335, e2e 78 (+8 skipped by design) on mobile + desktop; e2e now runs next-intl in strict mode.

**Known issues / notes**
- The S3 storage adapter is implemented but untested against a real bucket (deployment step).
- Web push is not implemented (the spec says "later — leave the interface ready"; notifications are rows + an email flush, so a push sender can be added to the flush).

**Next:** Phase 9 — Polish (PWA + offline shell, accessibility pass, empty/loading/error states, data export payload, full e2e run, README).

## Run stopped after Phase 8 (2026-09-28)

Stopped on the owner's instruction after Phase 8. Phase 9 (PWA and offline shell, accessibility pass, empty/loading/error states, the §10.1 data-export payload, the final full e2e run and the full README) has not been started. The README is still the short quick-start version.

## Owner decisions on the Blocked list (2026-09-28)

All four Blocked items and both review items are decided and applied (DECISIONS.md, last eight entries): weekly/bi-weekly periods only; mixed-rate overtime at the weighted-average rate; `paidWhenNotTaken` deleted; average-day formula unchanged; period ends at `workDayStart` the day after its last date, with approval gated on it; holiday multiplier is the total rate plus `holidayPremiumRequiresEligibility` (CA-BC on); wages per work-day. Nothing is blocked any more except the `WEEK_UNDEFINED` guard for legacy semi-monthly/monthly data and `NO_WAGE` / `AVERAGE_DAY_NOT_CONFIGURED`. Expected values updated in `tests/unit/pay-rules.test.ts`.

**Next:** Phase 9 — not started (waiting for the owner).

## Phase 9 — Polish — ✅ complete (2026-09-29)

**What works**
- **PWA:** installable manifest (icons, maskable icon, "Clock in / out" shortcut). Hand-written, network-first service worker (`public/sw.js`). Offline, the personal clock page opens from the device and punches go to the existing device queue, which syncs on reconnect. Any other page shows `/offline`, which links to the clock. The app keeps the clock page cached ("warms" it on business pages and after each punch). The cache is cleared on sign-out, on kiosk enrolment and when the sign-in page loads. An offline banner shows on every page.
- **Accessibility pass (WCAG 2.1 AA basics):** axe scans every screen for owner, employee and platform admin, on mobile and desktop. Mobile also checks for no horizontal scroll and 44 px touch targets. Fixes: darker muted/destructive colours for AA contrast, past shifts no longer faded with opacity, focusable labelled regions for the schedule grid and report tables, a skip link to `main` on every page, the message-thread list markup, and a locale hydration mismatch in message timestamps.
- **Empty / loading / error states:** empty states for holidays, blackout dates, positions and All my hours (the other lists already had them). Loading skeletons for Schedule, Clock and Requests. Translated error boundaries (root, and business pages with the navigation kept) plus a last-resort `global-error`.
- **§10.1 data export:** Account → "Download my data (JSON)", covering every business the user belongs to. Only messages they sent have text; received messages and announcements are metadata only. No PIN hash, no drafts. Rate-limited (5/hour) and audited per business.
- **Request account deletion** (§10 Account): request and cancel on the Account page. Audited, platform admins are emailed, and a queue shows on `/admin`. Nothing is erased automatically (see DECISIONS).
- **Deployability:** `next build` works without production secrets again (it failed before this phase). The server checks secrets at start-up. Security headers are set, `/sw.js` is served `no-cache`, `npm run admin:create` creates the first platform admin, and a `docker-compose.yml` is provided for local Postgres.
- **README:** setup, every env var, seed accounts with PINs, how to run each test suite, deployment checklist.

**Tests**: typecheck and lint clean. Unit 199, integration 152, e2e 98 (+12 skipped by design) on mobile 375 px + desktop (`npm run test:e2e`). `npm run test:e2e:prod` (accessibility + Phase 9 specs against a production build) passes, including punching offline from the cached clock page.

**Known issues / notes**
- Under `next dev` a cached page can't run its scripts offline (Next's hot-reload client is loaded at runtime), so the offline punch is covered only by `test:e2e:prod`. The dev run still checks that the clock page and the offline page are served offline.
- `docker-compose.yml` is untested (no Docker on the build machine). This build ran against the hosted Neon databases.
- Still open from earlier phases: web push (interface ready), profile photos, the S3 adapter against a real bucket, and what "erasure" should keep once a deletion request is processed.
- The accessibility check is automated (axe + touch targets + a keyboard skip-link test). A manual screen-reader walk-through on a real phone has not been done.

**Next:** all nine phases are complete. Next steps: the owner's review, then a supervised deployment (README §5).

## Schedule: click a cell to schedule someone (2026-12-06)

Built from the owner's chosen design (canvas option B2): see DECISIONS.md, last seven entries.

**What works**
- Desktop grid: clicking a person's cell opens a quick view with suggested hours (last week's shift, saved shifts, availability), editable times and role, live warnings including the minimum-daily-pay note, "Same hours on" other days, and "Save, then Tuesday" / "Save, then Aisha" (Enter). The trash icon deletes. "Full details" opens the full editor with a side panel, and "Back to quick view" returns.
- Empty cells show availability and time off, with a legend.
- "Copy week" popover with a month calendar, quick picks, fill/replace mode and a dry-run count. "Clear week" with a confirmation. Both have Undo in the toast.

**Tests**
- Unit: +9 (`tests/unit/shift-suggestions.test.ts`). Integration: +11 (`tests/integration/schedule-bulk.test.ts`): batch save is all-or-nothing, fill/replace copy, dry run, undo, clear-week notifications cancelled by undo, tenant scoping, planning data. E2E: the copy test was rewritten for the new popover with clear/undo, a new quick-view test was added, and an axe scan now covers both popovers.
- Full run: typecheck and lint clean. Unit 208 passed. Integration 162 passed, 1 failed. E2E 94 passed, 6 failed, 14 skipped (one of the failures, `onboarding › owner manages roles`, was flaky and passed on rerun).
- The other failures predate this change and depend on the date:
  - `tests/integration/schedule.test.ts › .ics feed`: the October 2026 fixtures are now older than the feed's 30-day window.
  - `tests/e2e/schedule.spec.ts › employees get My shifts` and `tests/e2e/requests.spec.ts › a cook sees only shifts they're eligible for`: on a Sunday the seed has no upcoming published shift, because only the current week is published.
  - `tests/e2e/settings.spec.ts › owner gives an employee a raise`: it expects "starts 2026-12-01", hard-coded, and that date has passed.

## Date-dependent tests fixed (2026-12-13)

The four tests listed above no longer depend on the day they run:
- `.ics` feed: shifts are created relative to today. The test now also checks that drafts and shifts older than 30 days are left out.
- My shifts and eligible shifts: the seed publishes each person's first shift of next week (see DECISIONS.md).
- Raise: the effective date is always 30 days ahead.

## Schedule: movable shift windows, times first, names link to People (2026-12-13)

- The quick view and the full editor can be dragged by their header (`src/components/app/use-drag-panel.ts`), with start and end at the top of both.
- Clicking a name in the desktop grid opens that person's page under People.

## Contact details can be changed, and the 12-hour clock (2026-12-13)

- Phone, address and emergency contact can be changed after onboarding: by the person on Account → My details, and on their page under People by themselves or a manager senior to them. This was missing from Phase 2 (§10 Account, §3 `employees.edit`).
- Every time is shown on the 12-hour clock, and on computers the time boxes are 12-hour too (`src/lib/clock-format.ts`, `src/components/app/time-input.tsx`).

## Filling open shifts, undo, weekly hours (2026-12-14)

- Fixed: switching a shift's off-site setting back to the location's own area was ignored when saving.
- Open shifts: the editor lists who could work them, and staff who could take one are told after publishing (`src/server/services/open-shifts.ts`).
- Undo after deleting, moving or editing one shift; weekly hours and overtime flag under each name.
- Not done, suggested to the owner: minimum staffing levels, quick view on phones, publishing part of a week, warning when two managers edit the same shift, position filter, printable week.

## Schedule: two managers on one shift, position filter, printing (2026-12-15)

- Saving or deleting a shift someone changed after you opened it shows what it is now and asks first. Dragging a changed shift refreshes the schedule instead of moving it (`shiftConflict` in `src/server/services/schedule.ts`, `conflict-notice.tsx`).
- Position chips above the schedule, remembered per business in the browser.
- Print button: the week on one landscape sheet, as filtered, without the app's menus or manager figures.
- Tests: typecheck and lint clean. Unit 229 passed. Integration: the new `shift-conflict.test.ts` passes (3); the full suite (180) passed before these changes and wasn't re-run. E2E full run: 109 passed, 2 failed, 19 skipped (by design). The three new e2e tests pass.
  - `onboarding › platform admin creates a business…` (desktop) failed once with a server error page and passed on re-run.
  - `schedule › statutory holidays` (desktop) failed in the full run and again when run right after the onboarding test: the grid briefly held two Thanksgiving badges. Run on its own it passes 3 out of 3, so it depends on what ran before it. The cause isn't found yet; to be discussed with the owner.
- Not done, decided with the owner:
  - Publishing part of a week: dropped. Publish always sends out the whole week.
  - Publishing one person's shifts early: a possible later idea, not planned.
  - Minimum staffing levels and the quick view on phones: not for now.

## Schedule: Day view, and simultaneous claims (2026-12-23)

- Week / Day switch on the schedule. Day shows one day by the hour: how many people are on in each position, then everyone's shifts as bars, with people who aren't working listed too (`day-view.tsx`, `src/lib/day-timeline.ts`). Works on phones, for staff (published shifts only) and in print.
- Fixed: ten people claiming one open shift at once sometimes left it with nobody, after a 30-second wait. Each transaction needed a second database connection for its reference checks and together they used up the pool (`src/server/db/tenant.ts`). The same applied to swaps, timesheet approval, time corrections and people's assignments.
- Fixed: on phones, going to another week left the day list with no day selected.
- Tests: typecheck, lint and production build clean. Unit 238 passed, integration 185 passed. E2E: mobile 54 passed, 15 skipped by design; desktop 62 passed, 6 skipped by design, 1 failed: the magic-link test opened a notification email that arrived at the same moment. It now looks for the sign-in email, and `foundation.spec.ts` passes on both sizes. E2E and integration ran against a temporary local Postgres.
- `schedule › statutory holidays` passed in every run today; why it failed on 2026-12-15 is still not known.
- Before launch: package security updates (`npm audit --omit=dev`: 35, 4 critical; Next.js and Better Auth have fixes).
- Not done: minimum people per hour and opening hours, to mark short hours in red.
