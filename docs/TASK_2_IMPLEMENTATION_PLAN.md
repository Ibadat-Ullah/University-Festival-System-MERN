# Task 2 Integration Plan

## Purpose and scope

This is an additive implementation plan for CSC336 Task 2 (P25). It extends
the existing Task 1 University Technology Festival application; it does not
propose rebuilding or replacing the current application. No Task 2 behavior is
implemented by this document.

The source brief reviewed was the local `Downloads\Task 02.pdf` (2 pages). The
PDF is not currently stored in the repository. Requirement
checklist items below are transcribed from that brief; items marked **Decision**
identify details the brief does not fully specify and that should be resolved
before implementation.

## Existing Task 1 architecture

- **Client:** React/Vite SPA, React Router routes in `client/src/App.jsx`,
  shared shell/navigation in `client/src/components/AppLayout.jsx`,
  role-guarded routes through `ProtectedRoute`, and Axios requests through
  `client/src/services/api.js`.
- **API:** Express app in `server/src/app.js`; routes, controllers, services,
  Mongoose models, and middleware are separated under `server/src/`.
- **Database:** MongoDB/Mongoose. Existing models are `User`, `Event`, and
  `FestivalSettings`. Task 2 persistence foundations are represented by
  `EventEntry`, `Team`, `TeamInvitation`, and `Notification`. Transactional team
  management, event-entry submission, and automatic waitlist-promotion
  workflows, withdrawal, and festival-clock close processing are implemented.
  Participant, organizer-enrollment, and notification inbox views are
  implemented against the backend APIs.
- **Authentication and authorization:** JWT session in an HttpOnly cookie,
  `loadUser`/`requireRoles` middleware, and roles `participant`, `organizer`,
  `admin`, and `judge`. Public registration creates participants only.
- **Festival clock:** `FestivalSettings.festivalClock` is the authoritative,
  administrator-advanced clock. Updates move forward at minute precision.
  Published event `startsAt` and `endsAt` define the registration-open interval
  `[startsAt, endsAt)`, not the live festival-day schedule.
- **Event management:** Organizers own and manage their events. A published
  event already has a capacity, format (`Workshop` or `Competition`), fee,
  immutable event code, and owner reference. Workshops currently have an
  overlap rule. Current event list/detail pages show catalogue information,
  not enrollment actions.
- **Current Task 1 participant data:** `User` already stores university and
  academic division (`A`, `B`, or `C`). Profile edits currently allow name and
  university only; division is not editable there.

### Relevant existing extension points

- Models: `server/src/models/User.js`, `Event.js`,
  `FestivalSettings.js`.
- Routes/controllers/services: `server/src/routes/eventRoutes.js`,
  `settingsRoutes.js`; corresponding controllers and
  `server/src/services/eventService.js`, `settingsService.js`,
  `authService.js`, and `userService.js`.
- Auth and errors: `server/src/middleware/auth.js`,
  `errorHandler.js`, `requireObjectBody.js`.
- Client routes/navigation and APIs: `client/src/App.jsx`,
  `components/AppLayout.jsx`, `pages/EventDetailsPage.jsx`,
  `pages/ParticipantDashboardPage.jsx`, `pages/ManageEventsPage.jsx`,
  `services/events.js`.

## Task 2 requirements checklist

### A. Event entry and participant allowance

- [x] Workshops accept individual participant entries; competitions accept
  team entries. Each entry, regardless of entrant count, occupies exactly one
  event place.
- [x] Participants can inspect event vacancies, queue size, their own event
  status, confirmations, and remaining festival-wide allowance.
- [x] An event accepts a new entry only while published registration is open
  according to the simulated festival clock.
- [x] Enforce a maximum of **three confirmed entries per participant across
  the festival**, including confirmed entries whose registration has since
  closed.
- [x] A confirmed competition entry counts once against every recorded team
  member's allowance. Waiting entries consume no allowance.
- [x] If an entry can be confirmed immediately, reject it if any entrant is
  already at the allowance limit. A valid entry may join a waiting list even
  when a member is at the limit.
- [x] Prevent a participant from appearing in two active entries for the same
  event. `confirmed` and `waitlisted` entries are both active.
- [x] Duplicate submissions must not create another active entry. Repeating an
  already completed withdrawal must not cause another state change.
- [x] Rejected or unauthorized operations must leave all related records
  unchanged.

### B. Competition teams and invitations

- [x] During open registration for a published competition, a participant can
  create a named team and becomes its captain.
- [x] Team size is at most four including the captain. A participant can
  represent different teams in different competitions, but may belong to only
  one team in a given competition.
- [x] Only the captain can invite registered participants by email or revoke
  one of that team's outstanding invitations.
- [x] Do not allow two outstanding invitations from a team to the same person.
  Invitations reserve no event capacity.
- [x] Only the addressed recipient can accept or decline an invitation.
- [x] Joining/forming a team expires that participant's other pending
  invitations for the same competition.
- [x] Participants can identify their teams by competition code and inspect
  captain, accepted roster, pending invitations, and entry status.
- [x] Participants can inspect their accepted team roster and their sent and
  received invitation history through participant-protected APIs.
- [x] Only the captain submits a team entry, and the saved entry snapshots all
  **two to four accepted members together**.
- [x] Confirmation or waitlisting locks the entry's roster and captaincy and
  expires the team's other outstanding invitations.
- [x] A member can leave while the roster is unlocked. A captain must transfer
  leadership to another accepted member before leaving.
- [x] Team membership changes are allowed only while the competition's
  registration is open.
- [x] Withdrawal unlocks the team. At competition closing, waitlisted teams
  unlock; confirmed teams remain confirmed.
- [x] Invitation history distinguishes sent and received invitations and
  preserves competition, team, sender, recipient, time, and final outcome,
  including accepted, declined, revoked, and expired.

Team assembly can begin with the captain as the sole accepted member so the
captain can invite others. Competition entry submission snapshots the complete
accepted roster and requires two to four members.

### C. Waiting lists, ordering, and promotions

- [x] A full event remains open to new valid waiting-list claims until its
  registration closes.
- [x] Per event, waiting claims rank by the division of the individual
  workshop entrant or the captain recorded at team-entry submission:
  `A` before `B` before `C`.
- [x] Within one division, earlier submissions rank first, including entries
  created in the same clock minute.
- [x] An entry blocked because any member has reached the three-confirmation
  limit stays in its original queue position.
- [x] Organizers can inspect only their own events and see capacity,
  confirmed occupancy, vacancies, queue size, ordered claims, team rosters,
  entry statuses, and every member currently blocking a claim.
- [x] No vacant place may remain while an eligible waiting claim exists.
- [x] After a withdrawal, settle eligible waiting claims across all currently
  open events without displacing existing confirmations.
- [x] When open events have vacancies, choose the event with the highest entry
  fee first; break event-fee ties by ascending event code compared as text.
  Within the selected event, apply its division/submission-time queue order.
- [x] Promotion changes the existing waiting entry to confirmed. Preserve its
  entry ID and original submission time; record its actual confirmation time.
- [x] Withdrawal of a confirmed entry releases its event place and the
  participant allowance; withdrawal of a waiting entry releases neither.
- [x] A fresh request after withdrawal is a new entry with a new ID and no
  inherited queue priority.

### D. Withdrawal and persistent notifications

- [x] Before registration closes, the individual workshop entrant, the
  recorded captain of a team entry, or the event owner may withdraw an active
  entry.
- [x] The event owner must supply a withdrawal reason. Participant/captain
  withdrawal does not require an owner reason in the brief.
- [x] Every entrant receives the initial decision, promotion, withdrawal
  (including its reason when supplied), and waiting-list expiry as applicable.
- [x] Invitees receive invitation and revocation notices. Captains receive
  acceptance and refusal notices.
- [x] Each qualifying state change creates one dated notice per recipient,
  identifying the event, action, and relevant team or entry. Rejected and
  repeated operations create no notice.
- [x] Participants can list notices, mark them read, and see an unread count;
  notice and read state persist across sessions.
- [ ] **Decision:** the brief requires notices but does not require outbound
  email delivery. Treat persistent in-app notifications as the baseline;
  confirm separately if email transport is also expected.

### E. Festival clock and closing-time processing

- [x] The simulated `FestivalSettings.festivalClock` governs entry,
  invitation, roster, withdrawal, promotion, and close-time eligibility.
- [x] When the clock advances across one or more registration closing times,
  apply every crossed closing time, not only the final clock value.
- [x] At each event's closing time, expire outstanding invitations and
  waitlisted entries, unlock waiting teams, and keep confirmed entries
  confirmed.
- [x] Generate the required expiry notices and settle other still-open events'
  eligible queues as required after the closure/clock advancement.
- [x] Keep existing Task 1 forward-only and minute-precision clock rules.
- [ ] **Decision:** clock time has minute precision, while queue order must
  distinguish submissions made during the same minute. Define submission
  ordering independently (for example, a server-generated sequence or
  sufficiently precise immutable creation timestamp) and use the simulated
  clock only for eligibility and close-time decisions.

### F. Access, refresh behavior, and deployment

- [x] Keep role checks on the API: participant actions require the owning
  participant/captain; invitation actions require the correct sender or
  recipient; organizers can inspect/manage enrollment only for their own
  events. Do not rely on hidden client buttons as authorization.
- [x] Do not grant new behavior to admin or judge roles unless Task 2 explicitly
  asks for it; current role restrictions remain in force.
- [x] All displayed statuses and counts must be current after page refresh.
- [x] Provide role-appropriate, mobile-friendly navigation and direct links to
  each new view.
- [ ] Deploy over HTTPS and push the same tested version to `main`.
- [ ] Privately submit live URL, repository URL, commit ID, and dedicated
  access for administrator, both organizers, and a participant. Keep
  credentials out of GitHub.

## Proposed data-model changes

Add these as new models/collections and retain the existing User/Event/
FestivalSettings records. Final field names are proposals; settle them against
the task's required serialization before implementation.

### `EventEntry` (canonical entry/history record)

Recommended fields:

- `event` reference and immutable `eventCode` snapshot.
- `entrantType`: `individual` or `team`; `team` reference for competitions.
- Immutable submission snapshots: ordered participant IDs, participant
  identity fields needed for display, captain ID, and the entrant division used
  for queue ranking.
- `submittedAt` (immutable ordering value) and `confirmedAt` (nullable).
- `status`: `confirmed`, `waitlisted`, `withdrawn`, or `expired`.
- Withdrawal actor/reason/time and expiry time where applicable.
- Timestamps and any transition metadata needed to explain current status.

The entry itself must retain its original ID, roster/captain snapshot, event
code, and submission time through promotion. A withdrawn historical entry is
retained; a subsequent application creates a new entry.

**Capacity interpretation:** existing `Event.capacity` is per Task 1 event
catalogue and should become a count of occupied *entries/places*, not people.
For a team, occupancy increases by one, not by team size. Update labels and
organizer reporting to say places/entries rather than participant seats.

**Historical participant view:** support lookup of every current and former
entry for each member without relying on mutable User profile fields. A
separate `EntryMember` relation is a candidate if the final design needs
database-enforced uniqueness of active event membership; alternatively use
transactional checks plus a suitable lock/claim collection. Do not assume a
unique multikey index on an embedded participant array alone will enforce the
required `(event, participant)` uniqueness.

### `Team` (competition-scoped team)

Recommended fields:

- `competition` Event reference and immutable competition-code snapshot.
- Team name, captain User reference, accepted member roster, and membership
  state/lock metadata.
- Invitation references may be queried rather than duplicated in the roster.
- Timestamps.

Represent one team per participant per competition, while allowing that same
participant to join teams in other competitions. Preserve member history
through entry snapshots even when the unlocked live team roster later changes.

### `TeamInvitation` (durable invitation history)

Recommended fields:

- Competition/Event and Team references plus immutable event-code/team identity
  snapshots if needed for historical display.
- Sender/captain and recipient User references; normalized recipient email.
- Created/updated timestamps and a state covering outstanding, accepted,
  declined, revoked, and expired.
- Actor and resolution timestamp/reason where appropriate.

Keep resolved invitations rather than deleting them. Enforce at most one
outstanding invitation for the same team/recipient with an appropriate
partial unique index and transactional checks.

### `Notification` (persistent inbox)

Recommended fields:

- Recipient User reference; event, entry, and team references as applicable.
- Immutable event-code/team/action snapshots for reliable historical notices.
- Action/type, readable message data, optional withdrawal reason, `createdAt`,
  and nullable `readAt`.
- An idempotency key or unique transition/recipient key to prevent duplicate
  notices under retries.

### Existing model changes (additive)

- `User.academicDivision` already exists. Snapshot its value on each applicable
  entry; later profile changes must not reorder a submitted claim.
- `Event` already has format, capacity, fee, status, code, and owner. Preserve
  these fields and immutable event code. Add only fields required by the
  finalized Task 2 contract (for example, an explicit participation policy
  only if format is not sufficient).
- `FestivalSettings` already stores the authoritative clock. No second clock
  should be introduced.
- Add indexes only after transition/query semantics are fixed. Candidates:
  entry queue `(event, status, divisionRank, submittedAt)`, participant
  history `(participant, submittedAt)`, event history/ownership, active
  membership uniqueness, outstanding invitation uniqueness, and unread
  notification lookup `(recipient, readAt, createdAt)`.

## API surface

The participant team-management portion is implemented in Express under
`server/src/routes/teamRoutes.js` and
`server/src/routes/teamInvitationRoutes.js`. Event-entry submission is
implemented in `server/src/routes/eventRoutes.js`. Organizer entry inspection,
notification inbox, and Task 2 frontend surfaces are implemented.

All routes remain under `/api`, use the existing cookie authentication and
central error format, and validate both role and resource ownership. The
following paths describe the implemented API unless explicitly marked as a
future option.

### Participant entries and history

- `GET /entries/me` — current and historical entries, statuses, snapshots,
  allowance used/remaining, and relevant event/team identity.
- `GET /events/:eventId/registration-summary` — public capacity, confirmed
  occupancy, vacancies, queue size, and registration status.
- `POST /events/:eventId/entries` — implemented. Submits the authenticated
  participant to a workshop or their accepted competition team; atomically
  validates the registration window, roster, active duplicates, allowance,
  capacity, team lock, invitation expiry, and initial notices.
- Waitlist settlement is automatic inside registration transactions and
  `EventEntry.save()` transactions that release active entries. The standalone
  service is `server/src/services/waitlistService.js`.
- `GET /events/:eventId/entries` — organizer-only enrollment report with
  ownership enforcement, ordered claims, roster snapshots, and allowance
  blockers.
- `POST /entries/:entryId/withdraw` — participant/captain withdrawal or
  owner withdrawal with required reason.

### Competition teams and invitations

- `POST /teams` with `eventId` and `name` — create a named competition team
  and assign its captain while registration is open.
- `GET /teams` and `GET /teams/:teamId` — list and inspect a participant's own
  teams and accepted roster.
- `POST /teams/:teamId/invitations` — captain invites an existing participant
  by normalized email.
- `GET /team-invitations?direction=received|sent|all` — show invitation history
  for the authenticated participant.
- `POST /team-invitations/:invitationId/accept` and
  `POST /team-invitations/:invitationId/decline` — recipient-only resolution.
- `POST /teams/:teamId/invitations/:invitationId/revoke` — current
  captain-only revocation.
- `DELETE /teams/:teamId/members/me` — leave only while roster is unlocked;
  captain must transfer leadership first.
- `PATCH /teams/:teamId/captain` — captain transfers leadership to an accepted
  member while the roster is unlocked.

### Organizer entry management

- `GET /events/:eventId/entries` — implemented. Verify event ownership and return
  capacity/occupancy/vacancies, ordered waitlist, rosters, statuses, and
  per-member eligibility/blocking reasons.
- Owner withdrawal uses the common entry withdrawal operation with a required
  reason; alternatively expose a dedicated owner route if it makes the
  authorization contract clearer.
- Ensure unrelated organizers receive `404`/`403` according to the existing
  resource-disclosure convention and never see another organizer's roster.

### Notifications

- `GET /notifications` — paginated recipient inbox.
- `GET /notifications` includes the persistent unread count.
- `PATCH /notifications/:notificationId/read` — mark own notice read only.

## Service and transaction boundaries

Keep controllers thin and put business rules in services, following Task 1.
Suggested new services:

- `entryService`: submit, inspect, withdraw, history, allowance, occupancy.
- `teamService`: create, list, roster membership, leave, captain transfer.
- `invitationService`: issue, accept, decline, revoke, expire, query history.
- `queueService`: compute priority, blocking reasons, promote eligible claims,
  and settle queues across open events. Implemented as
  `waitlistService.settleWaitlistsInSession`.
- `notificationService`: create idempotent recipient notices, list/read, unread
  counts.
- `festivalLifecycleService`: process every closing-time boundary crossed by
  `settingsService.advanceClock`.

Treat entry status, active memberships, event capacity, allowance, team lock,
invitation outcome, queue promotion, and notification creation as one logical
state transition. Use MongoDB transactions on Atlas (replica-set/transaction
support is required), and define how local development/tests get transaction
support. Add conditional writes/unique constraints or a serialization strategy
so simultaneous requests cannot oversell capacity, exceed an allowance, accept
conflicting team membership, or create duplicate active entries. A process
mutex alone is not sufficient for multiple Vercel instances.

Event registration now increments private lock-version counters for the
festival clock document, event, and each entrant in sorted participant-ID
order inside the transaction. This serializes capacity, clock-window, and
festival-allowance decisions across application instances; active-entry
partial unique indexes remain a second line of defense.

Waitlist settlement uses the same transaction requirement and lock-version
strategy. It repeatedly selects the highest-fee open event (ascending event
code as the tie-breaker), then the earliest eligible claim by saved division,
submission timestamp, and entry ID. It skips but does not mutate blocked claims,
and creates promotion notices with the status transition.

For `advanceClock`, preserve Task 1's compare-and-set/forward-only behavior but
run lifecycle changes in the same transaction as the clock update. Enumerate
closing times in `(previousClock, nextClock]` chronologically. At each boundary,
expire that event's pending invitations and waitlisted entries, unlock affected
waiting teams, persist notices, and settle still-open event queues without
changing existing confirmations. Make this idempotent so retries do not
duplicate notices or promotions.

## Frontend views and interaction plan

Use the existing React Router, AppLayout, shared components, mobile horizontal
navigation, Axios client, and role guards. Add focused views/components instead
of replacing current pages.

- **Event catalogue/detail:** expose vacancies, confirmed occupancy, queue
  size, and a participant's own status; offer individual workshop entry,
  competition team selection/creation, and waitlist submission while open.
- **Participant dashboard / My Entries:** show confirmed, waitlisted,
  withdrawn, and expired history; allowance used/remaining; original roster,
  captain, event code, submission/confirmation times; allow eligible withdrawal.
- **My Teams:** group teams by competition code; show captain, accepted roster,
  sent/received outstanding invitations, invitation history/outcomes, and
  competition entry status. Provide invite/revoke/accept/decline, unlocked
  membership changes, and captain transfer actions according to authorization.
- **Organizer event management:** add a per-owned-event entries view with
  occupancy/vacancies/queue and ordered claims; display all roster members and
  exact allowance blocks; allow owner withdrawal with a required reason.
- **Notifications inbox:** list dated notices and unread count; allow marking
  own notices read. Integrate unread count in role-appropriate mobile/desktop
  navigation.
- Add direct-link routes in `client/src/App.jsx`, protect them with
  `ProtectedRoute`, and test refresh/deep links against the SPA deployment
  fallback.
- Refresh or refetch authoritative entry/team/notification state after
  mutations. Do not rely on client-side counters for allowance/capacity.

## Integration order

1. **Freeze the contract:** map each checkbox above to the exact PDF wording;
   decide unresolved invitation notification channels, membership-history
   representation, direct waiting-list behavior when a place is vacant but an
   entrant is allowance-blocked, clock/submission timestamp semantics, and
   transaction support for local development.
2. **Design invariants and indexes:** finalize entry/roster snapshots, active
   membership enforcement, queue key, event place semantics, and idempotency
   keys. Write service-level transition tables before changing schemas.
3. **Add models and migration:** add entry, team, invitation, notification
   models and indexes; preserve existing Task 1 documents and back up data.
   Migration should be additive/idempotent and should not invent historical
   entries for existing accounts.
4. **Build transactional domain services:** team/invitation management,
   event-entry submission, withdrawal, queue promotion, notification writes,
   and close-time processing are implemented.
5. **Add controllers/routes and authorization:** participant history,
   availability, organizer enrollment, and notification read APIs are
   implemented and covered by backend tests.
6. **Integrate clock lifecycle:** implemented to transactionally process each closing time
   crossed by one advance; verify multi-event advances, retry idempotency,
   simultaneous requests, and no movement backwards.
7. **Build participant and team UX:** implemented event availability/actions,
   My Entries, My Teams, invitations, withdrawal confirmation, allowance
   display, and notifications inbox/unread state.
8. **Build organizer UX:** implemented owned-event enrollment inspection and
   reasoned owner withdrawal, with ownership enforced by the API.
9. **Test integration and regressions:** run the scenario matrix below plus all
   Task 1 tests, client lint/build, mobile/direct-route checks, and concurrency
   tests against a MongoDB deployment with transaction support.
10. **Deploy and submit:** configure environment/deployment without committing
    credentials; leave one workshop and one competition open; verify end-to-end
    on HTTPS; push the exact tested commit to `main`; privately deliver URLs,
    commit ID, and role-specific access.

## High-risk conflicts and decisions

1. **Capacity vocabulary and meaning:** Task 1 UI currently labels
   `Event.capacity` in participants/seats. Task 2 says every entry occupies one
   place. Update UI/statistics and all capacity calculations to count entries;
   competition roster size must not consume multiple event places.
2. **Festival allowance versus waitlist:** the three-entry limit counts
   confirmed entries, including closed events; waitlisted entries never count.
   A waitlisted claim can therefore be blocked at promotion time. It must keep
   its priority until eligibility changes or event close.
3. **Active membership uniqueness:** a user may join teams across different
   competitions but never two active entries in the same event. Keep this
   separate from one-team-per-competition checks and enforce across concurrent
   API instances, not only in React or a single Node process.
4. **Immutable entry history versus editable teams:** a team's roster may
   change only while unlocked, but every entry preserves the original roster
   and captain. Snapshot entry participants/captain at submission; never render
   historical membership solely from the current Team document.
5. **Queue fairness and team captain division:** queue rank uses the division
   of the workshop participant or the captain at team submission, not the
   current captain/profile. Snapshot it so leadership/profile changes cannot
   reorder claims.
6. **Global promotion ordering:** there are two priority layers: choose the
   open event with vacancy by fee descending/event code ascending, then choose
   its eligible queue entry by division and submission order. Do not replace
   this with a single global FIFO or event-catalogue sort.
7. **Clock precision and queue ordering:** the clock is minute-aligned, but
   same-minute queue submissions must still order deterministically. Keep
   immutable submission sequencing distinct from simulated-clock eligibility.
8. **Close-time crossing:** an admin may advance across multiple events'
   closing times. Processing only the final clock state would leave invitations
   and waitlists active incorrectly. Process each crossed boundary
   chronologically and idempotently.
9. **Notifications and atomicity:** creating an entry/promotion without its
   corresponding notice, or retrying and duplicating notices, violates the
   brief. Persist notifications in the same transaction or use a durable
   outbox/idempotent delivery mechanism.
10. **Cross-document concurrency:** capacity, allowance, membership, invitations,
    and notifications span documents. MongoDB Atlas transactions and conflict
    handling are foundational; no feature should be implemented as a sequence
    of unrelated writes.
11. **Task 1 organizer rules:** keep event ownership restrictions, publication
    state, workshop overlap rules, event code, and existing event management.
    Add enrollment capabilities without broadening organizer visibility.
12. **No new role assumptions:** the brief names participants, captains, event
    owners, and organizers, but does not define additional permissions for
    admins/judges. Preserve Task 1 role boundaries unless the instructor
    clarifies otherwise.

## Acceptance-test matrix

- [ ] Capacity 1: one individual or one multi-member team consumes exactly one
  place; the next valid claim waits.
- [ ] Three-confirmation limit at 0/2/3: immediate confirmation allowed only
  when every entrant remains under limit; a valid waitlist claim is accepted
  even when blocked; blocked claim keeps its queue position.
- [ ] Closed confirmed entries still count toward allowance; withdrawing a
  confirmed entry releases allowance and capacity; withdrawing a waitlist
  entry releases neither.
- [ ] Same-event duplicate and active membership conflicts are rejected,
  including parallel requests; no rejected operation changes any record.
- [ ] Queue order is division A/B/C, then actual submission sequence including
  same-minute requests; promotion retains entry ID/submission time and sets
  confirmation time.
- [ ] Multi-event promotion prioritizes fee descending then event code
  ascending, then event-local queue order; existing confirmations never move.
- [ ] Teams: size bounds, captain creation, one team/competition, different
  competition membership, invite uniqueness, sender/recipient authorization,
  invite acceptance/decline/revocation/expiry, and invitation history.
- [ ] Pending invitations expire when the participant joins/forms a team in
  that competition; confirmation/waitlisting expires the team's other
  invitations.
- [ ] Team roster/captain locked while confirmed or waitlisted; withdrawal
  unlocks; waiting expiry unlocks; confirmed close remains locked/confirmed.
- [ ] Member leave and captain transfer rules apply only while unlocked and
  registration is open; captain cannot leave before transfer.
- [ ] Participant, captain, and event-owner withdrawal authorization; owner
  reason required; withdrawal unavailable at/after close; repeat withdrawal is
  idempotent and emits no extra notice.
- [ ] Every invitation/entry/promotion/withdrawal/expiry notice goes once to
  each specified recipient, has event/action/team-or-entry/date context, and
  read state/unread count persists across login/refresh.
- [ ] Advancing across one or multiple closing times expires all due
  invitations/waitlists, sends notices once, unlocks waiting teams, preserves
  confirmed entries, and processes other still-open queues.
- [ ] Organizers can see enrollment data only for owned events; API direct
  requests enforce this even if UI routes are bypassed.
- [ ] Participant history remains correct after profile/team changes and
  includes entry ID, event code, original roster/captain, submission time,
  confirmation time when applicable, and current status.
- [ ] Mobile navigation, direct links, refresh behavior, and production HTTPS
  deployment work for each new view.
- [ ] Existing Task 1 auth, roles, public catalogue, event CRUD, clock,
  validation, and all current tests continue to pass.

## Implementation status

- [x] Task 1 codebase inspected.
- [x] Task 2 two-page PDF inspected.
- [x] Integration plan and requirements checklist prepared.
- [x] Task 2 model foundations created with snapshots, relationships,
  validation, and uniqueness indexes.
- [ ] Transactional Task 2 services, APIs, and frontend behavior remain to be
  implemented.
