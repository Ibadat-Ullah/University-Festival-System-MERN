# Festival Platform Documentation

This document explains how to set up and use the Festival Platform, how access
is divided between its four user roles, and the rules enforced by the website
and API. For HTTPS deployment and MongoDB Atlas instructions, see
[`README.md`](./README.md).

## Contents

- [Overview](#overview)
- [Requirements](#requirements)
- [Local setup](#local-setup)
- [Create the first administrator](#create-the-first-administrator)
- [Use the website](#use-the-website)
- [Roles and permissions](#roles-and-permissions)
- [Festival and event rules](#festival-and-event-rules)
- [API reference](#api-reference)
- [Validation and troubleshooting](#validation-and-troubleshooting)
- [Project structure](#project-structure)

## Overview

The application is a MERN festival-management platform:

- **Client:** React, Vite, Tailwind CSS, React Router, Axios, and Lucide React.
- **Server:** Node.js, Express, Mongoose, JWT, and bcryptjs.
- **Database:** MongoDB.

The festival clock and event registration times use the fixed timezone
`Asia/Karachi`. The local client runs at `http://localhost:5173`; the API
defaults to `http://localhost:5000`.

There are **no default accounts or passwords** in the project. Participants
register themselves. The first administrator is created once using the
bootstrap procedure below; that administrator creates organizer and judge
accounts.

## Requirements

- Node.js and npm.
- MongoDB running locally, or a MongoDB Atlas database.
- A modern browser.

## Local setup

1. From the project root, copy the server environment template:

   ```powershell
   Copy-Item server\.env.example server\.env
   ```

2. Edit `server\.env`. Set `MONGO_URI` to your MongoDB connection string.
   Generate different, unique values for `JWT_SECRET` and
   `ADMIN_BOOTSTRAP_TOKEN`; each must be at least 32 characters. To generate a
   random value, run this command twice and use a different result for each
   setting:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
   ```

   Keep the real `.env` file private and out of Git.

3. Install dependencies from the project root:

   ```powershell
   npm ci
   npm ci --prefix client
   npm ci --prefix server
   ```

4. Ensure MongoDB is available, then start the client and API:

   ```powershell
   npm run dev
   ```

5. Open [http://localhost:5173](http://localhost:5173). The Vite development
   server proxies `/api` requests to Express on port `5000`.

The API waits for MongoDB before it starts accepting requests. If using a
different client or API origin, configure the appropriate environment values;
see [`README.md`](./README.md).

## Create the first administrator

Admin bootstrap is a one-time API operation; there is no public admin
registration page. Choose the admin email and password yourself. In a second
PowerShell terminal, run the following command after replacing the example
values. Use the exact bootstrap token from `server\.env`:

```powershell
$body = @{
  name = "Festival Administrator"
  email = "you@example.com"
  password = "replace-with-a-private-strong-password"
  bootstrapToken = "paste-the-local-bootstrap-token-here"
} | ConvertTo-Json

Invoke-RestMethod -Uri "http://localhost:5000/api/auth/bootstrap-admin" `
  -Method Post `
  -ContentType "application/json" `
  -Body $body
```

Then sign in at [http://localhost:5173/login](http://localhost:5173/login)
using the email and password you supplied. The session is stored in an
HttpOnly cookie; the API does not return the JWT in its JSON response.

Bootstrap only works while no administrator exists and can be used once. If an
administrator already exists, the endpoint rejects the request. After the
first admin is created, remove or rotate `ADMIN_BOOTSTRAP_TOKEN` and restart
the API. Do not send passwords or secret tokens in chat or commit them to the
repository.

### Optional demo seed

The optional seed command creates a configured admin, two organizers, and
eight published events covering both formats and the `Upcoming`, `Open`, and
`Closed` states. It has **no built-in credentials**: configure distinct email
addresses and passwords in the `SEED_*` variables in `server\.env`, set
`SEED_CONFIRM=true`, and choose `SEED_FESTIVAL_START_DATE`. Seed passwords
must each be unique and 12–72 UTF-8 bytes.

Run the seed only against a database you intend to populate:

```powershell
npm run seed --prefix server
```

The seeder is additive and refuses unrelated or incompatible event data; it
does not delete data. Do not use it as a reset command or run it against a
production database without reviewing its preconditions. Remove the seed
passwords and confirmation flag from the environment after use.

## Use the website

### Visitors

1. **Home** shows festival information, the stored festival clock, published
   event count, and the nearest registration deadlines.
2. Open **Festival program** to browse published events across all three days.
   Filter scheduled sessions by festival day and venue; each event shows its
   server-reported remaining places. Unscheduled published events remain
   visible and link to their normal registration details; public cancellation
   notices link to an immutable cancellation record.
3. Open **Events** to browse the public catalogue. Search by title, filter by
   format or state, choose a sort order, clear filters, and move through
   six-event pages.
4. Select an event card to view its details, registration opening and closing
   times, capacity, venue, fee, and current state.
5. Select **Create account** to register as a participant, or **Sign in** if
   you already have an account.

### Participants

1. Register with your name, email, password, university, and academic division
   (`A`, `B`, or `C`). Public registration always assigns the participant role.
2. Sign in to see your participant dashboard and currently open events.
3. Open **My timetable** to see confirmed scheduled sessions in chronological
   order, waiting-list entries, and confirmed events awaiting allocation.
   Timetable data refreshes from the API on focus, periodically, or on demand.
4. Open **My profile** to update your name or university. Email and academic
   division are not editable there.
5. From **My registrations**, open an entry statement to see its fee, discount,
   verified payments, and current balance. Everyone on the entry roster can
   view the statement, including after withdrawal; only the recorded workshop
   entrant or competition captain can submit payment.
6. Submit a simulated payment reference for the full outstanding balance.
   References are unique across the festival and remain reserved after
   rejection. Do not enter real payment card or bank details.
7. Use **Sign Out** when finished.

### Organizers

An administrator must create your organizer account first. Sign in with the
email and initial password supplied by that administrator.

1. Open **Manage events** from the navigation or organizer dashboard.
2. Choose **Create event** and enter its title, description, format, venue,
   registration opening/closing times, capacity, and fee.
3. Save the event as a draft. Review it in your event list, then publish it
   when it is ready.
4. You can edit, publish, and unpublish only your own events. Publish or
   unpublish before registration opens. Once a published window has opened,
   only its title and description can be changed.

Event codes are generated automatically. The server validates registration
times, workshop overlaps, capacity, and fees; changing the browser form cannot
bypass those checks.

### Administrators

After signing in with the account created by bootstrap:

- The dashboard shows account and event statistics.
- **Users** lets you search and filter accounts, create organizer/judge
  accounts, and change account roles. Share initial staff passwords through a
  secure channel. Your own admin role is locked in the interface.
- **Festival settings** lets you set the festival name, three-day date range,
  and initial Asia/Karachi clock. Once any event is published, festival dates
  are locked.
- **Advance Clock** selects a later date and time. The clock cannot move
  backwards.
- **Payments** lists pending submissions and verified/rejected history. Verify
  only a pending full-balance reference, or reject it with a reason; the API
  records the administrator and simulated festival time for each decision.
- Administrators may view drafts and event statistics. They cannot create or
  edit events, but may permanently cancel a published event until attendance
  opens. Cancellation requires a reason and is available from the event details.

### Judges

An administrator creates judge accounts from **Users**. The organizer of a
competition assigns exactly three distinct judge accounts; assignments are
checked for session conflicts, versioned, and become fixed after the first
evaluation submission. Competitions cannot be scheduled until their three
judges are assigned. Workshops remain attendance-only and cannot receive
competitive judges.

Judges can view only competitions actively assigned to them, including the
session, and eligible teams with finalized attendance where the captain and
at least 75% of the roster are present and the invoice is settled. They can
view their own evaluation progress but cannot view another judge's evaluations,
manage events, edit participant profiles, or access administrator pages.

Each eligible team evaluation has Design, Execution, and Impact scores from
0–100 as whole numbers. Judges may save incomplete private drafts, but all
three scores are required to submit. A judge can revise their own submission
before publication; each submission creates an immutable version with that
judge as author and the stored festival-clock timestamp. Draft changes do not
alter the last submitted version, and judges cannot read or edit another
judge's scores.

## Roles and permissions

| Capability | Visitor | Participant | Organizer | Admin | Judge |
| --- | --- | --- | --- | --- | --- |
| Browse published events | Yes | Yes | Yes | Yes | Yes |
| Register a participant account | Yes | — | — | — | — |
| View own dashboard | — | Yes | Yes | Yes | Yes |
| Edit own participant name/university | — | Yes | — | — | — |
| View own drafts and manage own events | — | — | Yes | No | — |
| View all drafts and event statistics | — | — | No | Yes | — |
| Create organizer or judge accounts | — | — | — | Yes | — |
| Configure festival dates and clock | — | — | — | Yes | — |
| Create, update, and view full venue inventory | — | — | — | Yes | — |
| Review and verify/reject payment submissions | — | — | — | Yes | — |
| View active venues for event scheduling | — | — | Yes | Yes | — |
| Assign judges to an owned competition | — | — | Yes | — | — |
| View assigned competitions and personal progress | — | — | — | — | Yes |

Authorization is enforced by the API as well as by the client routes. Hiding a
button or entering a URL directly does not grant access.

## Festival and event rules

### Festival dates and clock

- The festival runs for three consecutive calendar days in `Asia/Karachi`.
- The administrator chooses the initial clock with minute precision.
- The clock is simulated and only moves forward. Event states update against
  the stored clock, not the server's real clock.
- Festival dates become permanently locked when the first event is published.

### Registration windows and event states

Event `startsAt` and `endsAt` are the registration-window opening and closing
times; they are **not** the event's festival-day schedule. A registration
window must open before it closes, use minute precision, and close strictly
before 00:00 on the first festival day. Its timestamps can be before the
festival dates and can be earlier than the simulated clock.

For published events:

- **Upcoming:** the stored clock is before registration opens.
- **Open:** registration has opened and the stored clock is before closing.
- **Closed:** the stored clock is at or after closing.
- **Draft:** the event is not published.

Opening time is inclusive; closing time is exclusive.

### Event rules

- Formats are `Workshop` and `Competition`.
- Capacity is a whole number from 1 to 20.
- Fees are whole PKR amounts from 0 to 6,000.
- Codes are generated and immutable; they contain uppercase English letters
  and digits only.
- An organizer may have at most two overlapping **published** workshops.
  Future registration windows count. Competitions are exempt, and windows
  which touch only at an endpoint do not overlap.
- Organizers can manage only their own events. Publish/unpublish actions are
  allowed only before registration opens. After opening, only the title and
  description are editable; deletion and publication changes are rejected.
- Only administrators can cancel a published event, and only before attendance
  opens. Cancellation is irreversible, even when registration has already
  opened. It releases the active venue/session and judge assignments, withdraws
  active entries, ends pending invitations, voids unpaid balances and pending
  payment submissions, and publishes a cancellation notice. Historical
  allocations and payment decisions remain available for audit.
- Once scheduled, organizers cannot return an event to unscheduled or delete
  it. They move it by creating a new allocation version; venue, format, and
  capacity cannot be changed through event details after scheduling. Admin
  cancellation clears only the active schedule while retaining immutable
  allocation history.

### Festival session allocations

- Session dates must be one of the configured three consecutive festival days.
- Organizers may schedule and move only their own non-cancelled events. Each
  allocation has one active venue and one festival day.
- Session start/end inputs use `HH:mm` in `Asia/Karachi`, between 09:00 and
  18:00 inclusive, on `:00` or `:30`; end must follow start.
- Workshops reserve one venue seat per advertised place. Competitions reserve
  four seats per team-capacity place, irrespective of enrollment.
- Two sessions may be back-to-back at one venue; overlapping sessions at that
  venue are rejected.
- Overlapping sessions are also rejected when a confirmed participant or
  actively assigned judge is committed to both events. New registrations and
  waitlist promotions that would confirm a participant in an overlapping
  session remain waitlisted.
- A schedule update must use the current allocation version. Rejected or stale
  updates leave the existing allocation unchanged. Conflict responses identify
  the conflicting event and the affected entry/assignment without exposing
  participant rosters or judge identities.
- Successful allocations are versioned and preserve immutable venue/event
  capacity snapshots and the stored festival-clock time. Schedule moves do not
  change registration-window `startsAt` or `endsAt`. Confirmed participants
  are notified after every successful first allocation and move.

### Event attendance

- Only the organizer who owns a published event can open its attendance, and
  only after the stored festival clock reaches the registration closing time.
  The event must have a valid current schedule allocation.
- Opening attendance snapshots the allocation and every confirmed entry's
  roster. The schedule and roster are fixed for the attendance record.
- Every snapshotted member must receive one `present` or `absent` decision.
  Members of an entry can be marked present only when its invoice is fully
  settled; unsettled entries may be marked absent.
- Attendance cannot be finalized while any confirmed member is undecided.
  Finalized attendance is immutable and retains the session, roster, decision
  actors, and festival-clock timestamps for later judging and qualification.

### Invoice generation

- Every confirmed entry has exactly one invoice, including entries confirmed
  before the program is scheduled; existing confirmed entries are backfilled
  at API startup.
- The invoice snapshots the original event fee and the entry's confirmation
  time. A 10% reduction applies only when confirmation is strictly before the
  registration-window midpoint; waiting-list submission time does not affect
  the calculation.
- The final discounted charge is calculated on the server and rounded to the
  nearest whole Pakistani rupee, with halves rounded up. The invoice retains
  the original fee, discount, amount due, verified amount, and outstanding
  balance.
- Zero-charge invoices are immediately settled. A unique invoice-per-entry
  database index prevents duplicate invoices.

### Participant payment submissions

- The recorded workshop entrant or competition captain can submit one
  simulated payment reference for the full outstanding invoice balance.
- Payment references are trimmed, compared without regard to case, and unique
  across the festival. A rejected reference remains reserved; a replacement
  submission must use a new reference.
- Only one payment submission can be pending for an entry. Settled invoices
  do not accept new submissions. Submission does not itself settle an invoice;
  administrator verification is a separate workflow.
- Administrators alone may verify or reject pending submissions. A rejection
  requires a reason and leaves the invoice balance unchanged. Verification
  applies the submitted amount once and settles the invoice when the balance
  reaches zero. Each decision is an immutable record with its administrator
  and festival-clock timestamp.
- Every participant in the immutable entry roster can read its invoice
  statement, including after withdrawal. Only the recorded payer can submit
  payment.

### Withdrawals and refunds

- Participants may withdraw their own individual entry or a team entry as its
  recorded captain; the owning event organizer may withdraw an entry with a
  reason. Existing registration-close restrictions still apply.
- Voluntary withdrawals create a refund entitlement for 70% of the invoice's
  verified payments. Organizer-initiated withdrawals create a 100% entitlement.
  Percentages are calculated by the backend and rounded to whole PKR, halves
  up. Pending or rejected submissions do not count as verified payments.
- Withdrawal voids the invoice's outstanding balance and any pending payment
  submission. The voided balance and payment decision remain in the financial
  history; the new entry receives its own invoice and statement.
- Refund entitlements are immutable records. Administrators may record
  installments with a festival-wide unique transaction ID and an idempotency
  key; an installment cannot exceed the remaining due amount. Statements show
  the entitlement, total refunded, balance due, and installment history.
- Repeated withdrawals do not create another entitlement or refund; repeated
  installment requests replay only when their idempotency key and payload
  match.
- Event cancellation creates a new 100% entitlement from each entry's verified
  invoice payments, including entries withdrawn earlier. It supersedes any
  previous entitlement while preserving installments already paid, voids all
  pending submissions without treating them as verified, and notifies affected
  entrants. Eligible waitlist claims are settled in other events only.
- Cancellation uses an idempotency key and preserves the pending-at-cancellation
  versus verified-before-cancellation decision history. A matching retry does
  not repeat withdrawals, refund entitlements, notifications, or audit effects.

### Catalogue ordering

The default catalogue groups events in this order: `Open`, `Upcoming`,
`Closed`. Within each state, it sorts by closing time ascending, then event
code descending. Explicit fee or closing-time sorts replace state grouping;
event code descending breaks ties. Public search matches titles; organizer
search also matches event codes.

## API reference

All endpoints are under `/api`. Authentication uses an HttpOnly session cookie.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /health` | Public | API and database health |
| `POST /auth/register` | Public | Create participant account |
| `POST /auth/login` | Public | Sign in |
| `POST /auth/logout` | Signed in | Revoke current session |
| `GET /auth/me` | Signed in | Read current account |
| `PATCH /auth/me` | Participant | Update name and university |
| `POST /auth/bootstrap-admin` | Bootstrap token | Create the first admin once |
| `GET /users`, `GET /users/stats` | Admin | Search accounts and account statistics |
| `POST /users/staff` | Admin | Create organizer or judge |
| `PATCH /users/:id/role` | Admin | Change a user's role |
| `GET /venues`, `GET /venues/:id` | Organizer, Admin | Organizers see active venues; admins see full inventory |
| `POST /venues` | Admin | Create a venue with a unique code and positive seat count |
| `PATCH /venues/:id` | Admin | Update venue details; reject capacity reductions that invalidate scheduled events |
| `GET /events/:id/allocation` | Owning Organizer | Read the current program allocation and expected version |
| `PUT /events/:id/allocation` | Owning Organizer | Schedule or move an event using `{ venueId, programDay, startTime, endTime, expectedVersion }`; time fields use `HH:mm` Pakistan time; returns privacy-safe conflict details on `409` |
| `GET /events/:id/judges` | Owning Organizer | List judge accounts, current assignments, and assignment version |
| `PUT /events/:id/judges` | Owning Organizer | Set exactly three distinct judges with `{ judgeIds, expectedVersion }`; an unscheduled competition may use an empty list to clear assignments; rejects conflicts and stale versions |
| `GET /judging` | Judge | View only actively assigned competitions, eligible teams, and personal evaluation progress |
| `GET /judging/events/:eventId/entries/:entryId/evaluation` | Assigned Judge | Read own private draft and submitted version history for an eligible team |
| `PUT /judging/events/:eventId/entries/:entryId/evaluation/draft` | Assigned Judge | Save private `{ scores: { design, execution, impact }, expectedVersion?, expectedRevision }`; scores may be blank (`null`) in drafts |
| `POST /judging/events/:eventId/entries/:entryId/evaluation/submit` | Assigned Judge | Submit all three whole-number scores using `{ expectedVersion, expectedRevision }`; appends an immutable version |
| `GET /events`, `GET /events/:id` | Public / permitted staff | Browse events and details |
| `GET /events/summary` | Public | Published count and next deadlines |
| `GET /program?programDay=&venueId=` | Public | Three-day program, venue/day filters, server-computed remaining places, and unscheduled events |
| `GET /entries/me/timetable` | Participant | Confirmed sessions, waiting-list entries, and unscheduled commitments |
| `GET /entries/:entryId/statement` | Entry roster participant | Read invoice statement and payment submission history, including after withdrawal |
| `POST /entries/:entryId/payments` | Recorded entrant or captain | Submit a full-balance simulated payment reference |
| `GET /payments/history?entryId=` or `GET /payments/history?reference=` | Admin | Retrieve a complete financial statement; provide exactly one identifier |
| `POST /entries/:entryId/withdraw` | Entrant/captain or owning Organizer | Withdraw before registration closes; create the policy-based refund entitlement, void outstanding invoice balance, and void any pending submission |
| `GET /payments?status=pending` | Admin | Review pending submissions; filter by status or use `all` for history |
| `POST /payments/:submissionId/decision` | Admin | Verify or reject once using `{ decision, reason?, idempotencyKey }`; rejection requires a reason |
| `GET /refunds?state=current` | Admin | Review current refund entitlements and installment history; use `state=all` for superseded versions |
| `POST /entries/:entryId/refunds` | Admin | Record a refund installment using `{ transactionId, amountPkr, idempotencyKey }`; amount is capped at the remaining entitlement |
| `GET /reports/financial?organizerId=&eventId=` | Admin | Jointly filter event statements by organizer and event; returns entry counts, verified receipts, refunds paid/outstanding, and net cash retained from ledger records |
| `GET /audit?eventId=&action=&page=&limit=` | Admin | Search paginated audit history with actor, festival time, and before/after values; automated actors are shown as `System` |
| `GET /notifications?page=&limit=` | Participant | Read only the authenticated participant's notification history |
| `PATCH /notifications/:notificationId/read` | Notification recipient | Mark an owned notification as read |
| `GET /events/stats` | Organizer / admin | Event-state statistics |
| `POST /events`, `PATCH /events/:id`, `DELETE /events/:id` | Organizer | Create or manage owned events |
| `POST /events/:id/publish` | Organizer | Publish a draft |
| `POST /events/:id/unpublish` | Organizer | Unpublish before opening |
| `POST /events/:id/cancel` | Admin | Permanently cancel a published event before attendance opens using `{ reason, idempotencyKey }` |
| `GET /events/:id/attendance` | Owning Organizer | Read current attendance, roster snapshots, invoice settlement, and decision progress |
| `POST /events/:id/attendance/open` | Owning Organizer | Open attendance after registration closes and snapshot the current allocation and confirmed rosters |
| `PATCH /events/:id/attendance/entries/:entryId/members/:participantId` | Owning Organizer | Mark one snapshotted member present or absent while attendance is open |
| `POST /events/:id/attendance/finalize` | Owning Organizer | Finalize only after every confirmed roster member has a decision |
| `GET /settings` | Public | Read festival settings |
| `PATCH /settings` | Admin | Update festival configuration and initial clock |
| `POST /settings/clock/advance` | Admin | Advance the simulated clock |

Event list filters include `search`, `format`, and `state`. Supported sort
values are `default`, `closingAsc`, `closingDesc`, `feeAsc`, and `feeDesc`.
The website requests six results per page.

## Validation and troubleshooting

- **Login fails / need admin credentials:** there are no default credentials.
  Create the first admin with the one-time bootstrap procedure above. If an
  admin already exists, bootstrap will not create another.
- **API does not start:** confirm MongoDB is running and `MONGO_URI` in
  `server\.env` points to the intended database.
- **Bootstrap is unauthorized:** verify the value sent as `bootstrapToken`
  exactly matches `ADMIN_BOOTSTRAP_TOKEN` in `server\.env`, and restart the API
  after editing the file.
- **A date or event is rejected:** check the Asia/Karachi timezone, minute
  precision, registration close-before-festival-day rule, and publication
  state.
- **An action is forbidden:** confirm the signed-in role is allowed to perform
  it. Organizers cannot manage another organizer's events; admins cannot
  manage event records.

Run checks from the project root:

```powershell
npm test
npm run lint
npm run build
```

## Project structure

```text
client/
  src/
    components/  Shared UI and layouts
    contexts/    Authentication state
    pages/       Route-level screens
    services/    API client and frontend services
server/
  src/
    config/      Environment and database configuration
    controllers/ HTTP request/response orchestration
    middleware/  Authentication, authorization, error handling
    models/      Mongoose schemas, relations, and indexes
    routes/      API endpoints
    scripts/     Seed and maintenance scripts
    services/    Business rules and database operations
    utils/       Errors, time helpers, and shared utilities
  test/          Backend tests
```
