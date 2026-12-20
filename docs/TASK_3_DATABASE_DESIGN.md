# Task 3 Database Design

## Scope and compatibility

This design prepares the existing MERN/Mongoose data layer for CSC336 Final
Task 3. It extends `User`, `Event`, `EventEntry`, and `Notification` where those
models already represent the required concepts, and introduces separate
collections for independently versioned or auditable records. It does not add
routes, controllers, business services, or user-facing workflows.

Compatibility constraints:

- Keep all existing `Event.startsAt` and `Event.endsAt` values as Task 1/2
  registration-window boundaries. Festival session times use separate fields.
- Keep the required legacy `Event.venue` string while new allocations use a
  `Venue` reference. Existing events default to unscheduled and continue to
  load without a venue reference.
- Preserve `EventEntry` IDs, rosters, captain snapshots, submission/confirmation
  times, and Task 2 statuses. Link financial, attendance, and evaluation data
  by immutable entry ID; do not rewrite old entries.
- Keep `FestivalSettings.festivalClock` as the sole authoritative simulation
  clock. All `festivalAt` values below are copied from that clock by services,
  not from the server wall clock.
- Monetary values are integer PKR. Decimal score averages are stored as
  MongoDB `Decimal128` so ranking decisions do not rely on display rounding.
- Unique indexes protect identity/deduplication; range conflicts and
  cross-document invariants still require transactions and service checks.

## Existing models to extend

### `Event` (`server/src/models/Event.js`)

Retain the current registration, ownership, fee, capacity, publication, and
event-code fields. Add optional/defaulted Task 3 fields:

| Field | Type / values | Purpose |
|---|---|---|
| `programState` | `unscheduled`, `scheduled`; default `unscheduled` | Public program state; published unscheduled events remain registrable. |
| `venueRef` | nullable `Venue` ref | Current allocated venue; keep legacy `venue` for compatibility. |
| `programDay` | nullable `YYYY-MM-DD` | Festival-local day selected for the session. |
| `sessionStartsAt`, `sessionEndsAt` | nullable `Date` | Actual session instants, distinct from registration window. |
| `scheduleVersion` | nonnegative integer, default `0` | Optimistic concurrency token; increment on each allocation/move. |
| `judgeAssignmentVersion` | nonnegative integer, default `0` | Optimistic concurrency token for organizer judge-set changes. |
| `attendanceState` | `not_open`, `open`, `final`; default `not_open` | Event attendance lifecycle. |
| `attendanceOpenedAt`, `attendanceFinalizedAt` | nullable `Date` | Festival-clock transition snapshots. |
| `cancellationRecord` | nullable subdocument | Immutable actor, reason, festival time, and idempotency key; expose only public cancellation details and retain `status: cancelled`. |

Schema validation checks the schedule fields are complete together, session
times have positive duration and use Karachi-local hour/half-hour boundaries,
and attendance timestamps agree with their state. The service validates that
the program day is within the configured three days, times are between 09:00
and 18:00 inclusive, event is eligible for allocation, the venue is active,
and seat capacity is adequate.

Competition scheduling requires exactly three distinct active assignments to
judge-role accounts. Organizers may assign the complete judge set before or
after a session is scheduled; an unscheduled competition can clear its set.
Scheduled assignments are checked for overlapping sessions, and assignment
versions reject stale replacements. Workshops are attendance-only and cannot
receive judge assignments.

An event that has been scheduled cannot return to `unscheduled` through
organizer scheduling; administrator cancellation clears only the active
allocation while retaining append-only `EventSessionAllocation` history.

### `EventEntry` (`server/src/models/EventEntry.js`)

Do not duplicate or replace entry history. Existing immutable roster and
captain snapshots supply Task 3 member access, competition identity, and
allowance calculations. Keep existing `confirmedAt` as the authoritative
confirmation time (including the time an entry is promoted). New collections
reference this ID for invoices, attendance, judging, rankings, appeals, and
refunds. Existing status enum remains unchanged; Task 3 cancellation uses the
existing withdrawn state with actor/reason metadata and a public event
cancellation record.

### `Notification` (`server/src/models/Notification.js`)

Extend the action enum without changing current Task 2 actions. Add actions
`event_allocated`, `event_rescheduled`, `payment_submitted`,
`payment_verified`, `payment_rejected`, `refund_entitlement_changed`,
`refund_installment_paid`, `event_cancelled`, `attendance_opened`,
`attendance_finalized`, `results_published`, and `appeal_decided`. Keep the
existing unique `dedupeKey` transition index; new callers include
entry/recipient/version or payment/refund operation identity in the key.

### Reused models

- `User`: use existing role and ObjectId references. Judge eligibility must
  check `role: judge` and assignment scope, not merely authentication.
- `FestivalSettings`: retain the one forward-only clock and three-day date
  range. No second festival clock or duplicated settings collection.
- `Team` and `TeamInvitation`: retain Task 2 history and team lock semantics.
  Task 3 stores the confirmed roster snapshot on `EventEntry` and never uses a
  mutable team roster to reconstruct an old invoice/result.

## New collections and relationships

All references use ObjectIds. Historical display-critical values (event code,
venue code/name, roster/entry/team names, schedule times, score values) are
snapshotted where stated so later edits or archival do not rewrite history.

### `Venue`

- `code`: required, trimmed, uppercase normalized, unique.
- `name`: required, trimmed, bounded string.
- `seatCount`: required positive integer.
- `status`: `active` or `archived`; archive rather than delete when referenced.
- `allocationLockVersion`: internal nonnegative integer concurrency token. Every
  transaction that changes a venue's allocations must increment it, including
  future event scheduling/move operations.
- Timestamps.

An event reservation requires `capacity` seats for a Workshop and
`capacity * 4` seats for a Competition. Existing allocations prevent reducing
venue seats below the maximum seat requirement of any scheduled event. Venue
capacity reductions and allocation writes must lock/update the same venue
version within their transaction to prevent a concurrent reduction from
invalidating a newly committed allocation.

### `EventSessionAllocation` (append-only session versions)

- `event`, immutable `eventCode`, positive `version`.
- `venue` ref plus immutable `venueCode`, `venueName`, and
  `venueSeatCountSnapshot`.
- `programDay`, immutable `sessionStartsAt`, `sessionEndsAt`,
  `timezone: Asia/Karachi`.
- Immutable event-format/capacity snapshots used for the allocation check.
- `changedBy` User ref and `festivalAt` snapshot from the stored clock.
- `previousVersion` (null for first allocation).

Unique `(event, version)` preserves each successful allocation. Query indexes
support event history and venue/day/time reporting. Range overlap is not
expressible as a unique index; the write service must lock the venue and
compare overlapping half-open intervals in a transaction. It must also check
confirmed participant rosters and active judge assignments across overlapping
sessions, serializing relevant participant/judge records with registration
locks. Back-to-back sessions are valid.

### `Invoice` (exactly one per confirmed entry)

- `entry` ref (unique), `event` ref, immutable event-code/format snapshots.
- Immutable `confirmedAt`, `registrationStartsAt`, `registrationEndsAt`,
  `baseFeePkr`, `discountPercent` (`0` or `10`), `discountPkr`, and
  `amountDuePkr`.
- `verifiedAmountPkr` and `balancePkr` are transaction-maintained projections
  of immutable verified-payment records; both are nonnegative integers.
- `status`: `unpaid`, `settled`, or `voided`.
- Optional `voidedAt` and `voidReason`.
- Timestamps.

One invoice is created when an entry becomes confirmed, including when a
waitlist claim is promoted. The discount uses `confirmedAt`, not `submittedAt`:
10% only if confirmation is strictly before the registration midpoint.
Calculation is server-side integer PKR. Calculate the net charge at the
discounted rate and round that final charge to the nearest PKR, with halves up;
`discountPkr` is the original fee less the rounded charge. A zero-due invoice
starts `settled`. The unique entry index prevents invoice duplication.

At runtime initialization, backfill invoices for every already-confirmed
entry before serving requests. Each backfill uses a transaction and the same
unique entry index as normal confirmation, so interrupted runs can safely
resume without replacing financial snapshots.

### `PaymentSubmission` and `PaymentVerification`

`PaymentSubmission` stores one attempted simulated payment:

- `entry`, `invoice`, `event`, immutable `payer` and reference snapshots.
- `reference`: trimmed submitted reference; `normalizedReference`: trimmed,
  case-normalized value with a festival-wide unique index.
- `amountPkr`: positive integer equal to the full outstanding balance at
  submission; `idempotencyKey`; `status`.
- `status`: `pending`, `verified`, `rejected`, or `voided`.
- `submittedAt` from the festival clock.

Indexes: unique normalized reference across all statuses (rejected references
remain reserved); partial unique `entry` for `status: pending`; unique
`(payer, idempotencyKey)`. A retry with an existing key must compare the
normalized request payload and return the original outcome only when identical.

`PaymentVerification` is the immutable one-time decision/receipt:

- Unique `paymentSubmission` ref; `entry`, `invoice`, `event`, amount snapshot.
- `decision`: `verified`, `rejected`, or `voided`.
- `decidedBy` User ref or explicit `actorType: system`; rejection/void reason
  where required; `festivalAt`; idempotency key.
- `submissionStatusAtDecision` snapshot for cancellation audit.

The verified decision is the receipt source. A cancellation that encounters a
pending submission records it as voided; a previously verified receipt remains
verified and refundable. A unique submission reference prevents two decisions
from becoming receipts.

### `AttendanceRecord`

One record per confirmed `EventEntry`:

- `event`, `entry`, immutable allocation-version/session snapshot.
- Immutable submitted-roster snapshots (participant ID, name, captain marker).
- Per-member decision: `pending`, `present`, or `absent`; decision actor and
  `festivalAt`.
- Record state: `open` or `final`, with opening/finalization actors and times.

Unique `entry`; query index `(event, state)`. Validate unique roster member IDs,
valid decision metadata, and no pending member when final. Opening/finalizing
attendance and final decisions are transactional. Service additionally
requires registration closed, a scheduled event, and a settled invoice before
marking a member present.

### `RefundEntitlement` and `RefundInstallment`

`RefundEntitlement` is an immutable versioned entitlement per entry:

- `entry`, `invoice`, `event`, positive `version`, `source`.
- `source`: `voluntary_withdrawal`, `organizer_withdrawal`, or
  `event_cancellation`.
- `verifiedAmountSnapshotPkr`, `percent` (`70` or `100`), `entitlementPkr`,
  `refundedBeforePkr`, optional `supersedes` ref, `festivalAt`, and actor or
  System marker.
- `state`: `current` or `superseded`.

Unique `(entry, version)` and one partial unique current entitlement per entry.
Cancellation appends a 100% entitlement that supersedes the earlier one; it
does not delete it. Entitlement is based on verified receipts and uses
nearest-whole-PKR half-up rounding.

`RefundInstallment` is an immutable refund transaction:

- `entry`, `invoice`, `event`, and `entitlement` refs.
- `transactionId` and normalized transaction ID; normalized value unique
  festival-wide, including transactions from superseded entitlements.
- Positive integer `amountPkr`, admin actor, `festivalAt`, idempotency key.

Unique `(actor, idempotencyKey)` prevents retried installments. The service
checks the current effective entitlement minus all prior installments for the
entry inside a transaction; it rejects over-refunds. Keep old installments
when cancellation replaces entitlement.

### `EventJudgeAssignment`

- `event`, `judge` User ref, assignment slot `1..3`, `assignedBy`,
  `assignedAt`, optional `revokedAt`, `state: active|revoked`.
- Unique partial `(event, judge)` and `(event, slot)` where state is active.
- Index `(judge, state, event)` for the judge's scoped workspace.

Exactly three distinct active assignments is enforced by the assignment
service in a transaction and is a prerequisite for scheduling a competition.
Revocations are retained as history. The assignment service serializes changes
with event and judge locks, rejects stale assignment versions and conflicting
sessions, and blocks replacement once any evaluation is submitted.

### `JudgeEvaluation` and `EvaluationSubmission`

`JudgeEvaluation` is the unique `(event, entry, judge)` draft head:

- Assignment/event/entry/judge refs.
- Optional draft scores for Design, Execution, Impact; each integer 0..100.
- `draftUpdatedAt`, `latestSubmissionVersion`, and state `draft|submitted`.

`EvaluationSubmission` is immutable version history:

- `evaluation`, `event`, `entry`, `judge`, positive `version`.
- Required integer scores Design, Execution, Impact (0..100 each).
- `submittedAt` festival-clock snapshot.
- Unique `(evaluation, version)` and lookup indexes `(event, entry, judge)`.

Updating an unfinished draft never edits a submitted version. A new submission
appends a version; author scoping is enforced in the evaluation service.

### `ResultPublication`

Immutable publication snapshot per event/version:

- `event`, positive `version`, `publishedBy`, `publishedAt` from festival clock.
- Ordered ranking snapshots: entry/team refs, team name and roster snapshots,
  integer criterion sums and weighted-total numerator for exact comparisons,
  criterion averages and weighted total as `Decimal128`, rank.
- Excluded-entry snapshots with exclusion reason and no rank.
- Unique `(event, version)`; index `(event, publishedAt)`.

The service computes unrounded averages and weights (Design 20%, Execution
45%, Impact 35%). Store the sums across the three judges and exact common-
denominator total numerator (`20 * DesignSum + 45 * ExecutionSum + 35 *
ImpactSum`, denominator 300) so sorting does not depend on floating-point or
display rounding. Sort by numerator, Execution sum, then original entry
`submittedAt`/ID. Display rounding must not alter stored ordering. Publication
versions are append-only; an appeal acceptance creates a new version rather
than modifying old results.

### `Appeal` and `AppealDecision`

`Appeal` is one immutable challenge per entry/competition:

- `event`, `entry`, recorded `captain`, criterion (`Design`, `Execution`, or
  `Impact`), written grounds, challenged publication ref/version.
- `submittedAt`, first-publication time snapshot, state
  `submitted|needs_review|accepted|rejected`.
- Unique `(event, entry)` enforces one criterion challenge per team in that
  competition.

`AppealDecision` preserves every administrative review:

- `appeal`, positive decision version, `reviewedPublication` ref/version.
- `decision: accepted|rejected`, required reason, admin actor, `festivalAt`.
- On acceptance, certified integer criterion score (0..100), different from
  the challenged certified value; otherwise absent.
- Idempotency key; unique `(appeal, decisionVersion)` and
  `(admin, idempotencyKey)`.

The appeal service enforces the exclusive 12-festival-hour deadline from the
first publication and requires a fresh decision if the challenged ranking was
superseded. The decision and corresponding new ranking are committed together.

### `AuditRecord`

- Optional `event` ref and immutable event-code snapshot; action enum for
  allocations, payment decisions, refunds, cancellation, attendance,
  assignments, result publication, and appeal decisions.
- `actorType: user|system`; nullable `actor` ref for System actions.
- `festivalAt`; immutable `before` and `after` snapshots (`Mixed`, bounded and
  redacted by service); related collection/record ID.
- Unique idempotency/dedupe key.
- Index `(event, action, festivalAt)` and `(actor, festivalAt)`.

Audit rows are append-only and inserted in the same transaction as the action.
They must not contain credentials, payment secrets, or unrelated private
rosters.

## Financial reports

Do not add a mutable `FinancialReport` collection. Reports are read models
aggregated from invoices, verified `PaymentVerification` receipts,
`RefundEntitlement` current versions, and `RefundInstallment` rows. Filter by
organizer and event jointly. Calculate verified receipts, refunds paid,
refunds outstanding, entry-status counts, and net cash retained from ledger
facts. Add a materialized report only if measured scale later requires it, with
an explicit rebuild/reconciliation strategy.

## Status and validation summary

| Record | Status values | Core validation |
|---|---|---|
| Venue | `active`, `archived` | Unique normalized code; positive integer seats. |
| Event | existing `draft`, `published`, `cancelled`; program `unscheduled`, `scheduled`; attendance `not_open`, `open`, `final` | Schedule fields complete together; positive half-hour-aligned session; attendance state/time consistency. |
| Invoice | `unpaid`, `settled`, `voided` | Nonnegative integer PKR; verified <= due; balance projection consistent; zero due settles. |
| PaymentSubmission | `pending`, `verified`, `rejected`, `voided` | Positive integer full-balance amount; globally unique normalized reference; only one pending per entry. |
| PaymentVerification | `verified`, `rejected`, `voided` | One immutable decision per submission; rejection/void requires reason. |
| AttendanceRecord | `open`, `final`; member `pending`, `present`, `absent` | Entry-unique; roster unique; final requires all decisions. |
| RefundEntitlement | `current`, `superseded`; source `voluntary_withdrawal`, `organizer_withdrawal`, `event_cancellation` | Nonnegative integer entitlement; immutable version; at most one current per entry. |
| RefundInstallment | Append-only transaction | Positive integer amount; globally unique normalized transaction ID. |
| EventJudgeAssignment | `active`, `revoked` | Judge role and exact three distinct active assignments enforced transactionally. |
| JudgeEvaluation | `draft`, `submitted` | Draft criteria optional but bounded whole 0..100; one head per event/entry/judge. |
| EvaluationSubmission | Append-only version | All three integer scores required, 0..100; unique version per evaluation. |
| ResultPublication | Append-only version | Unique event/version; consecutive positive ranks; excluded entries have no rank. |
| Appeal | `submitted`, `needs_review`, `accepted`, `rejected` | One per event/entry; recorded captain; written grounds and valid criterion. |
| AppealDecision | `accepted`, `rejected` | Required admin/reason; certified integer 0..100 only on acceptance. |
| AuditRecord | Append-only | Actor is User or System; festival timestamp, action and unique dedupe key. |

Mongoose document immutability is not a security boundary for raw MongoDB update
operations. Services must restrict write paths, and audit/ledger collections
must only be inserted through transaction-aware services.

## Transaction boundaries

The following writes must use MongoDB transactions (deployment database must
support transactions):

1. **Allocate/move session:** lock the stored festival date/clock snapshot,
   expected event schedule version, affected venue versions, and confirmed
   participant/active judge records; verify seat requirement and venue,
   participant, and judge conflicts; update current Event allocation/version;
   insert immutable `EventSessionAllocation` and deduplicated participant
   notices. Return only conflicting event details and identifiers for the
   organizer's own affected entry or assignment.
2. **Confirm/promote entry:** preserve Task 2 clock/event/participant locks;
   check scheduled-session conflicts before confirmation; retain conflicting
   claims in their existing waitlist positions; create exactly one Invoice
   when confirmation succeeds; lock the team as before; insert notifications.
3. **Submit payment:** lock invoice and outstanding balance; validate caller,
   amount, reference, pending submission, and idempotency key; insert one
   `PaymentSubmission`.
4. **Verify/reject/void payment:** lock submission and invoice; insert immutable
   `PaymentVerification`; update submission and invoice projection; audit and
   notify. Cancellation and verification serialize on these records.
5. **Withdraw/refund:** lock entry/invoice; preserve Task 2 withdrawal
   transition; void balance and pending payment; append entitlement; ensure
   waitlist settlement; insert audit/notices.
6. **Refund installment:** lock current entitlement and invoice; calculate
   remaining due from ledger; insert installment, audit and notice once.
7. **Cancel event:** lock event, festival clock, invoices, and registration
   transitions; retain the cancellation snapshot; release the active
   allocation/judges, withdraw active entries, terminate pending invitations,
   void balances/pending submissions, append replacement entitlements based
   only on verified amounts, preserve pending-at-cancellation decisions,
   notify, and settle other open-event queues.
8. **Attendance:** lock event schedule/rosters; open only after registration
   close; snapshot allocation and confirmed entries; commit every decision;
   finalize only when all are complete.
9. **Judge assignment/evaluation:** lock assignment set when first submitted
   version is created; save draft separately; append complete submission and
   audit atomically.
10. **Publish results:** lock event and current evaluations/attendance;
    recheck owner, completeness and qualification; insert immutable ranking
    version, event publication pointer, audit, and notices together.
11. **Rule appeal:** lock appeal and challenged/current publication; reject or
    require refresh on stale ranking; append decision; for acceptance append
    exactly one new full ranking; audit and notify changed members atomically.

Unique indexes are the final defense against duplicate invoice, reference,
payment decision, refund transaction, active judge assignment, evaluation
version, publication version, appeal, and audit/idempotency records. Retry
handlers must distinguish an identical idempotent replay from key reuse with a
different payload.

## Migration and rollout notes

This phase adds schema definitions only. It does not backfill invoices or
rewrite event/entry records. Before any workflow is enabled:

1. Back up the target database and run index creation/migration in staging.
2. Backfill exactly one invoice for each existing confirmed entry using its
   existing event fee and `confirmedAt`; report missing event/fee/time instead
   of guessing.
3. Leave existing events `programState: unscheduled`; keep their legacy venue
   string and registration window untouched.
4. Verify unique indexes against existing data before deploying writes.
5. Deploy schema additions before API services that depend on them; roll back
   application code without deleting append-only history collections.

No live database migration or production mutation is part of schema
preparation.
