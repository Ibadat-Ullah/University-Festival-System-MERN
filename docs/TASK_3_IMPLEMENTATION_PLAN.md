# Task 3 Implementation Plan

## Scope and guardrails

This plan is based on the Task 3 brief supplied for CSC336 / Final Task 3 /
P25 and the current repository source. It is an incremental extension of the
Task 1/2 application, not a rewrite. No Task 3 feature is implemented by this
document.

- Preserve the existing React/Vite client, Express/Mongoose API, authentication
  contract, role checks, forward-only Asia/Karachi festival clock, Task 1 event
  catalogue, and Task 2 team/entry/waitlist behavior.
- Keep the server authoritative for permissions, clock decisions, financial
  calculations, scheduling conflicts, attendance, scoring, rankings, and
  reports.
- Do not perform production data resets or mutations while implementing.
- Treat payment as a simulated, auditable workflow. Do not integrate a real
  payment processor.
- Add each phase's data migrations and regression tests before moving to the
  next dependent phase.

## Project status from source inspection

### Existing architecture

- **Client:** React/Vite SPA, route table in `client/src/App.jsx`, shared
  navigation/layout in `client/src/components/AppLayout.jsx`, role guards in
  `ProtectedRoute.jsx`, and Axios client in `client/src/services/api.js`.
- **API:** Express app in `server/src/app.js`, with route/controller/service/
  model layers under `server/src/`; `loadUser`, `requireRoles`, centralized
  errors, Helmet, and credentialed CORS are already used.
- **Persistence:** MongoDB/Mongoose models are `User`, `Event`,
  `FestivalSettings`, `EventEntry`, `Team`, `TeamInvitation`, and
  `Notification`.
- **Roles:** `participant`, `organizer`, `admin`, and `judge` are already
  represented in `User`; public registration creates participants. Admin can
  create judges and organizers. `authService.js` normalizes email, explicitly
  fixes public registration to the participant role, and uses a one-time
  bootstrap token for the first admin. `authController.js` issues a
  production-secure, HttpOnly, SameSite Strict session cookie; `auth.js`
  verifies JWT token versions and role middleware enforces protected routes.
  Logout increments the user's token version to invalidate existing sessions.
- **Task 1:** Event CRUD and publication, ownership rules, three-day festival
  configuration, forward-only simulated clock, `Asia/Karachi` handling,
  public catalogue, and event-state rules are implemented in source.
- **Task 2:** Entry snapshots, teams/invitations, confirmed/waitlisted/
  withdrawn/expired states, three-confirmation allowance, transactional
  registration/withdrawal, queue ordering/promotion, clock-close processing,
  organizer enrollment reports, and persistent notifications have
  corresponding models, services, routes, UI, and backend tests.
- **Available validation:** `server/test/` contains Node test-runner coverage
  for auth, events, settings, Task 2 models, registration, teams, waitlists,
  clock lifecycle, seeding, and runtime. The client has lint/build scripts but
  no client test suite was found during this inspection.

### Task 3 implementation status

The user-directed implementation has completed Task 3 Phases 3–16. This
includes administrator venue management; owner-scoped scheduling and conflict
protection; the public program and participant timetable; invoice generation;
payment submission and verification; attendance; withdrawals/refunds; event
cancellation and cancellation refunds; judge assignment/access control; private
evaluation drafts and immutable submissions; server-side qualification and
ranking; immutable result publication versions; public and participant result
views; and captain appeals with administrative decisions and ranking revisions.
Complete financial/audit reporting remains for later phases.

Some foundations are reusable, not evidence that these Task 3 behaviors work:

- The `EventJudgeAssignment`, `JudgeEvaluation`, and `EvaluationSubmission`
  models predate Phase 13. Assignment APIs use the first model; the judge
  workspace and evaluation APIs scope to active assignments and the author's
  private draft/history.
- `Event` has a legacy free-text `venue` plus registration `startsAt` and
  `endsAt`. Those times are registration-window boundaries, not the scheduled
  festival session. Venue inventory, versioned allocation, public program
  browsing, and participant timetable workflows are implemented.
- `EventEntry` preserves the roster, captain, original submission time,
  confirmation time, and current Task 2 status. Financial, attendance,
  evaluation, and result histories use separate referenced records.
- Task 2 transactions, version-lock fields, unique indexes, and notification
  dedupe keys are useful patterns. They do not yet guarantee Task 3 financial,
  schedule, idempotency, privacy, or concurrency rules.
- Cancellation uses the administrator workflow; organizer deletion remains a
  separate operation and must not be treated as cancellation history.

This status is a source review, not a claim that every existing production
workflow was re-executed during this inspection.

## Task 3 requirements checklist

### A. Public program and participant schedules

- [x] Public visitors can browse the three-day program by festival day and
  venue, open event details, and see remaining places.
- [x] Published events awaiting allocation remain visible and registrable,
  clearly marked **Unscheduled**.
- [x] Participants see confirmed scheduled sessions in time order; waitlisted
  entries and confirmed-but-unscheduled commitments are distinct lists.
- [x] Event details and participant schedules use assigned session data,
  without reinterpreting Task 1 registration-window `startsAt`/`endsAt`.

### B. Venue inventory and allocation

- [x] Admin creates/views/updates venues with unique normalized code, name,
  and positive seat count; backend routes enforce admin-only access.
- [x] Workshop allocation requires venue seats at least equal to advertised
  event capacity.
- [x] Competition allocation requires at least four venue seats per team-place
  of event capacity, independent of actual registrations.
- [x] Venue capacity reductions are rejected when they would invalidate a
  scheduled event allocation.
- [x] Event owner can assign an owned event to exactly one venue and one
  festival day; first allocation and later moves have explicit versions.
- [x] Sessions start/end on `:00` or `:30` between 09:00 and 18:00
  Asia/Karachi, with positive duration and within a festival day.
- [x] Back-to-back venue sessions are allowed and overlapping allocations at
  the same venue are rejected.
- [x] Confirmed participant and assigned judge conflicts are rejected.
- [x] An allocated event may be moved but cannot be returned to unscheduled.
- [x] Rejected moves preserve the prior allocation and return a conflict to
  the organizer without disclosing another event's private roster.
- [x] First allocation and each successful move notify the affected event's
  confirmed members.
- [x] Current allocation is retrievable and stale-version updates are rejected;
  transactional venue locks serialize incompatible bookings.

### C. Invoices and simulated payments

- [x] Every confirmed entry has exactly one durable invoice/statement,
  including entries confirmed before program release.
- [x] Invoice snapshots original event fee and confirmation time. A 10%
  reduction applies only when confirmation is strictly before the registration
  window midpoint; midpoint equality receives no reduction.
- [x] Calculate the due amount from the original confirmation, including
  entries promoted from a waitlist; use nearest-whole-PKR rounding with halves
  up.
- [x] Zero-charge invoices settle immediately.
- [x] Workshop entrant or captain recorded at confirmation may submit a
  simulated payment against the full outstanding balance.
- [x] At most one payment submission is pending per entry. Reference is
  trimmed/case-normalized and unique festival-wide, including rejected
  submissions; a replacement uses a new reference.
- [x] Admin alone verifies/rejects pending payments; rejection records a
  reason. Settled invoices reject further submissions.
- [x] All snapshot roster members retain read-only statement access after
  withdrawal; a later entry gets a separate invoice.
- [x] Identical retries do not duplicate submissions, notifications, audit
  records, or balance effects.

### D. Withdrawals, refunds, and event cancellation

- [x] Voluntary participant/captain withdrawal creates refund entitlement of
  70% of verified payments, rounded halves up; organizer-caused withdrawal
  creates entitlement for 100%.
- [x] Withdrawal voids outstanding balance and any pending payment submission.
- [x] Admin cancellation applies only to a published event before attendance
  opens, cannot be reversed, and preserves a public cancellation record.
- [x] Cancellation releases venue/judges and removes the event from active
  schedules; active entries become withdrawn, pending invitations end, and
  eligible claims elsewhere are settled without promoting into the canceled
  event.
- [x] Cancellation voids balances and pending submissions. Every verified
  payment for that event becomes fully refundable, including payments attached
  to previously withdrawn entries; cancellation entitlement replaces earlier
  entitlement and subtracts amounts already refunded.
- [x] Admin can settle refunds in installments with festival-wide unique
  transaction IDs; no installment exceeds the remaining entitlement.
- [x] Preserve whether payment verification happened before cancellation.
- [x] Notify all affected entrants, including those whose refund entitlement
  changed. Repeated cancel/withdraw/refund operations have no duplicate
  effects.

### E. Schedule-aware confirmation, attendance, and waitlist

- [x] Before confirming an entry, check every roster member's confirmed
  scheduled sessions; any participant conflict blocks confirmation/promotion.
- [x] Conflict does not prevent an otherwise valid claim from joining a full
  event's waitlist.
- [x] After a schedule move or withdrawal, globally settle eligible claims
  across open events: higher event fee first, then ascending event code; within
  an event use Division A, B, C then original queue order.
- [x] Schedule-conflicted and allowance-blocked claims remain in their original
  queue positions. A promotion immediately consumes one of each member's
  three-entry allowance.
- [x] Organizer can open attendance for a scheduled event only after
  registration closes according to the simulated festival clock. Opening
  attendance freezes session allocation and confirmed rosters.
- [x] Record present/absent for every confirmed roster member before finalizing
  attendance; only members of fully settled entries may be marked present.
- [x] Attendance cannot be edited once final.
- [x] A competition team qualifies only when the captain and at least 75% of
  its submitted roster are present; round required headcount up. Excluded
  teams receive a reason and no rank. Ranking calculations require settled
  invoices and finalized attendance.
- [x] Workshops support attendance but do not receive competitive scores.

### F. Judges, evaluation, results, and appeals

- [x] Organizer assigns exactly three distinct judges to each scheduled
  competition. Judges see only their assigned events, session details,
  attendance-eligible teams, and their own evaluation progress.
- [x] Judge assignments are immutable after the first evaluation submission.
- [x] Each judge records whole 0-100 Design, Execution, Impact scores; all
  criteria are required for submission.
- [x] Private drafts and submitted versions are distinct. Judges may revise
  their own submissions before publication; preserve every submitted version,
  author, and festival-clock time. Draft edits never replace the last submitted
  score.
- [x] Only the owner may publish, only after every eligible team has three
  submitted evaluations and at least one team qualifies.
- [x] Unpublished evaluations remain private to their author. First published
  rankings are immutable and notify every eligible member.
- [x] Results use unrounded criterion averages; weighted total is Design 20%,
  Execution 45%, Impact 35%. Tie-break by higher unrounded Execution average,
  then original entry submission order. Ranks are consecutive from one.
- [x] Display score values are formatted to two decimals with halves up.
- [x] Visitors can choose a competition and publication version; participants
  can see their criterion averages, rank, and score.
- [x] Recorded captain may appeal one criterion once per competition with
  written grounds. Window opens at first publication and closes exactly 12
  festival hours later, excluding the closing instant. Later publication does
  not restart the window; timely appeals remain actionable after event close.
- [x] Admin rules on each appeal with reasons. Stale-ranking decisions require
  fresh review against the current ranking. Acceptance certifies a different
  whole 0-100 criterion average, preserves judge records and prior rulings,
  and publishes exactly one new ranking of all teams.
- [x] Rejection leaves ranking intact. Notify appellant and every member whose
  rank or displayed score changed.

### G. Reporting, audit, access, and delivery

- [x] Participants can inspect original fee, discount, charge, verified
  receipts, balance, refund entitlement, installments, and refund still due.
- [x] Admin can retrieve the same statement/history by entry ID or payment
  reference.
- [x] Reports jointly filter by organizer and event and include entry counts by
  status, verified receipts, refunds paid, refunds outstanding, and net cash
  retained (verified receipts less refunds paid), with receipts read from
  verified decision records and refunds from installment records.
- [x] Admin can trace allocations, payments, cancellations, and appeal rulings
  by event/action, with actor, festival time, and before/after values.
  Automated actors are explicitly `System`.
- [x] Allocation audit rows are written in the schedule transaction; existing
  allocation versions are backfilled idempotently at runtime, and missing
  version history fails initialization rather than fabricating a snapshot.
- [x] Notifications retain immutable history, use a unique transition key, and
  are readable only by the authenticated participant recipient.
- [ ] Enforce least privilege, private roster protection, judge assignment
  scope, participant ownership, and owner/admin boundaries on the server.
- [ ] Independent sessions agree after refresh; concurrency, retry,
  idempotency, and financial invariants are tested.
- [ ] Document all application API operations in repository documentation.
- [ ] Deploy the final tested commit to existing HTTPS sites and privately
  submit site/API URLs, repository/commit ID, and dedicated credentials for
  each role including three judges. Keep all credentials out of GitHub.

## Existing files to extend

### Backend

- `server/src/models/Event.js` - replace reliance on free-text venue for
  program allocation; add schedule state, venue/day/session fields, allocation
  version, attendance/cancellation/publication state as appropriate.
- `server/src/models/EventEntry.js` - keep Task 2 immutable roster, submit and
  confirm snapshots; link invoice/attendance/evaluation/result history without
  overwriting entry history.
- `server/src/models/User.js` - reuse role field and token-version auth.
  Add no financial or judging privilege to a role without explicit checks.
- `server/src/models/FestivalSettings.js` - use the existing clock for all
  simulated-time transitions; do not introduce a second clock.
- `server/src/models/Notification.js` - extend action schema and dedupe rules
  for allocation, payment, refund, cancellation, attendance, result, and appeal
  notices.
- `server/src/services/eventService.js` - preserve Task 1 registration-window
  validation/ownership and reconcile administrator cancellation semantics.
- `server/src/services/registrationService.js` and
  `server/src/services/waitlistService.js` - create invoices at confirmation
  and add schedule conflict checks without altering Task 2 ordering or queue
  position.
- `server/src/services/entryService.js` and
  `server/src/services/festivalLifecycleService.js` - coordinate withdrawals,
  cancellation, close-time operations, and cross-event settlement.
- `server/src/routes/eventRoutes.js`, `entryRoutes.js`, `settingsRoutes.js`,
  notification routes, and their controllers - preserve existing endpoints
  while adding strict role/resource checks.
- `server/src/app.js` - mount new API routers and centralized middleware.
- `server/test/` - expand existing Task 1/2 regression coverage and add
  Task 3 service/API and concurrency/idempotency tests.

### New backend models/services/routes (proposed separation)

- Implemented: `Venue` model, admin management service/routes, and organizer
  read-only access to active venues for scheduling.
- Implemented: `programService` and organizer-owned event allocation routes.
- `Invoice` (unique per confirmed entry), immutable `PaymentSubmission`/receipt
  history, and immutable `RefundInstallment` records. A separate payment
  reference registry or globally unique normalized reference index may be
  needed to preserve references across rejected submissions.
- `EventEvaluation` (private draft plus versioned immutable submissions),
  `AttendanceRecord`/per-entry attendance snapshots, `ResultPublication`
  (immutable ranking versions), `Appeal`/ruling history, and `AuditLog`.
- `programService` for allocation/conflict/version checks; `invoiceService`
  and `refundService` for financial state machines; `attendanceService`;
  `evaluationService`/`resultsService`; `appealService`; `auditService`;
  `reportService`.
- Routes/controllers grouped by venues, allocations/program, invoices/
  payments/refunds, attendance, judging/evaluations/results/appeals, audit,
  and financial reports. Every write is transaction-bound and validates
  idempotency and expected version.

### Frontend

- Admin venue management and organizer allocation controls are implemented in
  `client/src/App.jsx`, `AppLayout.jsx`, and `ManageEventsPage.jsx`; add the
  remaining role-aware public program, participant statement/schedule,
  attendance/judge-management, and admin payment/refund/audit routes.
- Extend `EventForm.jsx`, `EventsPage.jsx`, `EventCard.jsx`, and
  `EventDetailsPage.jsx` to distinguish registration windows from assigned
  festival sessions and show unscheduled state and remaining places.
- Extend the assigned-competition `JudgePage.jsx` with the remaining private
  draft/submission workflow and publication-aware results.
- Add pages/components for public day/venue program, participant schedule and
  statements, venue administration, allocation editor/conflict dialog,
  attendance, payment submission/verification, refund processing,
  evaluation/results/appeals, audit, and reports.
- Extend `client/src/services/task2.js` or add cohesive services for the new
  APIs; never compute authoritative balances/ranks/conflicts in React.
- Update direct-link, loading, stale-version, empty/error, and confirmation
  states responsively.

## Proposed API operations

Final names and payload shapes should be settled with each implementation
phase and documented in root `REQUIREMENTS.md`.

| Area | Candidate operations | Access |
|---|---|---|
| Venues | `GET/POST /api/venues`, `GET/PATCH /api/venues/:id` | Admin only |
| Program allocation | `GET /api/events/:id/allocation`, `PUT /api/events/:id/allocation` with expected version | Owning organizer |
| Public program | `GET /api/program?day=&venue=` | Public read (not implemented) |
| Financial statements | `GET /api/entries/:id/invoice`, participant `GET /api/entries/me/invoices`, admin lookup by entry/reference | Roster members; admin |
| Payments | `POST /api/entries/:id/payments`, admin `GET /api/payments`, `POST /api/payments/:id/verify`, `POST /api/payments/:id/reject` | Confirmed entry payer; admin decisions |
| Refunds | Participant/organizer withdrawal using existing route; admin `POST /api/entries/:id/refunds` installments | Authorized entry actor; admin installment |
| Cancellation | `POST /api/admin/events/:id/cancel` or admin-protected event operation | Admin only |
| Attendance | `POST /api/events/:id/attendance/open`, `GET/PUT /api/events/:id/attendance`, `POST .../finalize` | Event owner; read scopes enforced |
| Judges/evaluations | `GET/PUT /api/events/:id/judges`, `GET /api/judging`; evaluation draft/submission/version APIs remain | Event owner for assignments; assigned judge for own work |
| Results/appeals | Owner publish endpoint; public publication/version read; participant appeal; admin appeal decision | Role, roster, and event scope |
| Reports/audit | Admin reports with joint organizer/event filters; audit search by event/action | Admin; redact private rosters as required |

Use explicit request IDs/idempotency keys for financial submissions, refunds,
cancellation, attendance finalization, result publication, and appeal
decisions. Use optimistic allocation versions for scheduling changes.

## Implementation sequence: small dependent phases

Each phase is a separate prompt-sized unit. Finish its schema, service/API,
frontend when applicable, migration, tests, and Task 1/2 regression checks
before starting its dependents.

### Phase 0 - Contract and invariants

1. Translate this checklist into request/response contracts and state diagrams.
2. Resolve ambiguities listed below with the instructor before coding.
3. Inventory real data shape/counts in a backup or isolated staging database;
   never infer that destructive migration is safe.
4. Define invariants for every transaction, notification, idempotency key,
   event version, immutable record, and role.

**Exit:** agreed schema/API contracts, migration/rollback strategy, and test
fixtures. Depends on none; all phases depend on it.

### Phase 1 - Venue and program allocation foundation

1. Add Venue schema and unique normalized code index.
2. Add event session allocation fields/state/version while retaining existing
   registration dates and legacy venue for safe migration/read compatibility.
3. Implement seat calculations, day/hour/half-hour validation, day bounds, and
   overlap detection.
4. Implement transactional venue/event version locks, owner authorization,
   stale-write rejection, private-safe conflict response, retrievable current
   allocation, and allocation/move notifications.
5. Add admin venue UI and organizer allocation editor; expose public program
   filtered by day/venue including published unscheduled entries.

**Depends on:** Phase 0. **Blocks:** schedule-aware waitlist, attendance,
cancellation, public schedule, and result event context.

### Phase 2 - Invoice snapshots and migration

1. Define one invoice per confirmed EventEntry with immutable fee and
   confirmation-time snapshots, discount calculation, and integer
   half-up rounding.
2. Create invoice transactionally on immediate confirmation and waitlist
   promotion; zero-charge invoices are settled at creation.
3. Backfill invoices for existing confirmed entries from authoritative event
   fee and `confirmedAt`; report entries that cannot be reconstructed, do not
   silently guess.
4. Add member/admin statement reads; retain access for all roster snapshots
   after withdrawal.
5. Test midpoint strictness, promotions, early historical entries, rounding,
   zero charge, and duplicate invoice prevention.

**Depends on:** Phase 0. **Blocks:** payments, attendance eligibility, refunds,
and reports.

### Phase 3 - Simulated payment ledger

1. Add immutable submissions/verification records and case-insensitive,
   trimmed, festival-wide unique references, retaining rejected references.
2. Add participant payment submit route; authorize only workshop entrant or
   recorded captain; permit only outstanding full balance; enforce one pending
   submission.
3. Add admin list/detail and verify/reject routes with reason and expected
   state/version; verify exactly once and update invoice atomically.
4. Add participant statement/payment UI and admin review UI.
5. Add concurrent submission/decision, duplicate reference, settled-balance,
   replacement-reference, idempotent retry, and authorization tests.

**Depends on:** Phase 2. **Blocks:** settled-entry attendance, refund accounting,
cash reports, and cancellation financial behavior.

### Phase 4 - Schedule-aware entries and global promotion

1. Add confirmed roster conflict checks against assigned sessions during
   immediate confirmation and promotion; retain waitlist submission on conflict.
2. Extend global queue settlement to re-evaluate capacity, three-entry
   allowance, and schedule conflicts without changing skipped queue positions.
3. Trigger settlement after a successful schedule move or relevant withdrawal;
   never move already-confirmed entries to make room.
4. Add regression tests for participant double-booking, a single conflicting
   team member, a conflict removed by reschedule, queue priority, and
   simultaneous moves/registrations.

**Depends on:** Phase 1 and existing Task 2 transaction locks. **Blocks:**
schedule-safe attendance and reliable move behavior.

### Phase 5 - Attendance, withdrawal, refund entitlement

1. Add attendance-open/final state and per-confirmed-roster present/absent
   records; enforce registration-close via festival clock and scheduled-event
   requirement.
2. Snapshot/freeze allocation and roster when attendance opens; finalize only
   when every confirmed member has a decision; make final attendance immutable.
3. Define and enforce "fully settled entry" as an explicit invoice predicate;
   block marking present until the predicate holds.
4. Record participant/captain voluntary versus organizer-initiated withdrawal
   actor and calculate 70%/100% entitlement from verified receipts. **Done.**
5. Add admin installment refunds with globally unique transaction IDs,
   balance/version locks, amount caps, idempotency, and full statement
   histories. **Done.**

**Depends on:** Phases 1-3. **Blocks:** cancellation/refund reconciliation,
qualification, scoring, and financial reports.

### Phase 6 - Administrator cancellation and lifecycle

1. [x] Replace organizer cancellation with an admin-only transition available
   until attendance opens, including after registration opens.
2. [x] In one transaction, preserve public cancellation details, release venue
   and judges, withdraw active entries, terminate pending invitations, void
   balances/submissions, and emit deduplicated notices.
3. [x] Apply full refund entitlements to verified payments, including prior
   withdrawals; supersede earlier entitlements and subtract prior installments.
4. [x] Preserve verified-before-cancellation versus pending-at-cancellation
   evidence; pending payments are voided, never silently verified.
5. [x] Settle eligible waitlists elsewhere, never the canceled event.
6. [x] Add cancellation idempotency, focused lifecycle/refund tests, and public
   cancellation notices and administrator UI.

**Verification note:** transactional behavior is covered by the repository's
mocked Mongoose tests; a live MongoDB replica-set race test remains necessary
to validate production transaction retry behavior.

**Depends on:** Phases 1-5. **Blocks:** final financial/audit reporting.

### Phase 7 - Judge assignment and versioned evaluation

1. Add assignment records, exactly-three-distinct-judge validation and
   assigned-competition-only reads; freeze assignments on first submitted
   evaluation.
2. Add private drafts and immutable submitted versions with server festival
   timestamps and author.
3. Require all three integer criteria; allow a judge to revise only their own
   submission before publication without overwriting earlier versions.
4. Add judge UI and organizer progress view; ensure workshop attendance does
   not enter scoring.
5. Test cross-event reads, draft privacy, assignment freeze races, and
   submitted-version retention.

**Depends on:** Phase 1 and Phase 5. **Blocks:** qualification and results.

### Phase 8 - Qualification, ranking, publication, public results

1. Compute team qualification from captain plus `ceil(0.75 * roster size)`,
   retain exclusion reasons, and require finalized attendance.
2. Compute unrounded averages and weighted total server-side; apply exact
   tiebreakers and consecutive rank ordering; format display values with
   half-up two decimals.
3. Publish only by event owner when all eligible teams have three submitted
   scores and at least one team qualifies.
4. Persist immutable publication versions/rankings and notify eligible
   members; keep pre-publication evaluations private except to their author.
5. Add public competition/version result selection and participant personal
   result view.

**Depends on:** Phases 5 and 7. **Blocks:** appeals.

### Phase 9 - Appeals and revised ranking versions

1. Enforce one criterion appeal per recorded captain/team/competition, written
   grounds, first-publication festival-clock deadline (12 hours, exclusive),
   and timely appeal actionability after event close.
2. Preserve appeal, ranking version challenged, admin decision, reason, and
   certified replacement score as immutable history.
3. Require fresh admin review when the challenged ranking is superseded.
4. On acceptance, certify a different whole criterion score, preserve original
   judge records, publish exactly one new complete ranking, and notify
   appellant plus members whose rank/display score changed.
5. Test deadline edges, simultaneous publication/appeal/decision, stale
   decisions, retry idempotency, and rejected appeals leaving rankings intact.

**Depends on:** Phase 8.

### Phase 10 - Reports, audit, complete UI, and API documentation

1. Add audit events for allocation, payments, refunds, cancellations, and
   appeal rulings with actor or `System`, event, festival time, and before/
   after snapshots.
2. Add statement lookup by entry/reference and jointly filtered organizer +
   event financial/entry reports; derive totals from ledger records, not
   mutable counters alone.
3. Complete public, participant, organizer, judge, and admin views; validate
   all direct URLs, loading/error states, responsive layouts, and server-side
   redaction.
4. Update root `REQUIREMENTS.md` with every actual API method/path, access
   policy, request constraints, and response semantics; update README setup
   only if deployment/configuration changed.
5. Run complete Task 1/2/3 tests, client lint/build, migration checks,
   concurrency/idempotency tests, and isolated end-to-end workflows.

**Depends on:** Phases 1-9.

### Phase 11 - Staging verification and deployment

1. Back up and migrate a staging copy; verify data reconciliation, indexes,
   rollback, production-like MongoDB transactions, and three judge accounts.
2. Run end-to-end tests across all roles and sessions, including contention
   and lost-response retries; test mobile/desktop.
3. Deploy the exact verified commit to existing HTTPS frontend/API, verify
   health and role access, and inspect persisted state after independent
   refreshes.
4. Push only the tested version to `main`; privately provide URLs, repository,
   commit ID, and assessment access. Never put passwords or database
   credentials in Git.

**Depends on:** Phase 10.

## Cross-cutting data integrity and security risks

| Risk | Required mitigation |
|---|---|
| Venue/time-of-check race lets two organizers reserve the same slot | Transactionally lock venue and event versions, check overlap inside transaction, and commit reservation with expected version. |
| Stale schedule overwrite | Require allocation version/ETag on every change; reject stale versions even where the requested slot is free. |
| Private roster disclosure in conflict details or reports | Return only necessary event/entry identifiers, conflict category and time; enforce owner/admin scoping and redact other rosters. |
| Capacity reduction strands allocations | Compute required seats for every scheduled event and reject venue/capacity changes that violate existing bookings. |
| Discount/fee changes alter historical liabilities | Snapshot original fee and `confirmedAt` on invoice creation; never recalculate existing statements from mutable Event fields. |
| Rounding or midpoint boundary mismatch | Central server money/time helpers, integer arithmetic, strict `< midpoint`, explicit halves-up tests. |
| Duplicate/replayed payment, refund, cancel, or publish | Unique normalized references/transaction IDs, state preconditions, idempotency keys, and transactional writes/outbox dedupe. |
| Overpayment/oversized refund under parallel admin decisions | Conditional balance/version updates in MongoDB transactions; enforce caps against current ledger-derived amount. |
| Cancellation races payment verification | Serialize both on invoice/payment state; record whether verification committed before cancellation and determine refund from verified ledger only. |
| Payment pending at cancel incorrectly becomes receipt | Void pending submission atomically without marking it verified; preserve its pending-at-cancellation audit state. |
| Confirmed entries double-booked after move or waitlist award | Check every snapshot roster member and use participant locks consistently with Task 2 allowance locks. |
| Attendance/scores changed after final/publication | Immutable final attendance and publication snapshots; append new evaluation/ranking versions rather than rewriting history. |
| Judge sees another assignment, roster, or private draft | Query scope by authenticated judge assignment and author; test direct ID enumeration and API calls. |
| Appeal window uses wall clock or restarts on re-publication | Use persisted festival clock and immutable first-publication time; compare exact exclusive 12-hour boundary. |
| Reports disagree with financial history | Derive receipts/refunds/net from immutable verified/installment ledger records and reconcile against invoice snapshots. |
| Schema migration breaks current entries or legacy free-text venues | Additive, idempotent migration with dry run, backups, compatibility reads, reconciliation report, and staging rehearsal. |

## Remaining decisions for later phases

Phase 12 resolves cancellation ownership in favor of administrators and makes
cancellation replace prior entitlements with a full verified-payment
entitlement, less installments already paid.

1. What exactly qualifies as a **fully settled entry** for present attendance:
   invoice balance zero only, or also no pending submission?
2. Should an approved payment that races with event cancellation be considered
   verified before cancellation only if its transaction committed first? The
   implementation uses transaction order as the audit source; live replica-set
   concurrency verification remains outstanding.
3. Is the venue seat count a total facility-wide physical capacity, or does
   each event reservation consume the event's full workshop/team seat
   requirement for the entire session? The plan assumes full session
   reservation.
4. Does "confirmed participant ... cannot be booked for overlapping sessions"
   include a participant in an entry whose invoice is not settled? The plan
   assumes every confirmed entry reserves the participant's slot, while
   attendance-present eligibility separately requires settlement.
5. Should venue deletion be prohibited whenever referenced historically, or
   only while active allocations exist? The recommended design is soft archive
   when referenced, preserving history.
6. The brief says a published event with no allocation remains registrable.
   Confirm whether registration can close before or after allocation; proposed
   behavior is to retain Task 1 registration rules regardless of allocation.

## Recommended implementation order

Proceed in this dependency order:

**Contract/invariants -> venues and versioned program allocation -> invoice
snapshots/backfill -> payment ledger -> schedule-aware confirmation/waitlist ->
attendance/withdrawals/refunds -> administrator cancellation -> judge
assignments/versioned evaluations -> qualification/results publication ->
appeals -> reports/audit/API docs -> staging, full regression, deployment.**

Do not begin with UI-only work or combine payment, cancellation, and scoring
into one large change. Their correctness depends on stable snapshots,
transactions, and immutable histories introduced by earlier phases.