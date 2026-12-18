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
2. Open **Events** to browse the public catalogue. Search by title, filter by
   format or state, choose a sort order, clear filters, and move through
   six-event pages.
3. Select an event card to view its details, registration opening and closing
   times, capacity, venue, fee, and current state.
4. Select **Create account** to register as a participant, or **Sign in** if
   you already have an account.

### Participants

1. Register with your name, email, password, university, and academic division
   (`A`, `B`, or `C`). Public registration always assigns the participant role.
2. Sign in to see your participant dashboard and currently open events.
3. Open **My profile** to update your name or university. Email and academic
   division are not editable there.
4. Use **Sign Out** when finished.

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
- Administrators may view drafts and event statistics but do not own or manage
  events. Event creation and management belong to organizers.

### Judges

An administrator creates judge accounts from **Users**. Sign in with the
provided credentials to view the judge workspace and your account identity.
Judges can browse public events but cannot manage events, edit participant
profiles, or access administrator pages.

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
- Organizers can manage only their own events. Publish/unpublish and cancel
  actions are allowed only before registration opens. After opening, only the
  title and description are editable; deletion and publication changes are
  rejected.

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
| `GET /events`, `GET /events/:id` | Public / permitted staff | Browse events and details |
| `GET /events/summary` | Public | Published count and next deadlines |
| `GET /events/stats` | Organizer / admin | Event-state statistics |
| `POST /events`, `PATCH /events/:id`, `DELETE /events/:id` | Organizer | Create or manage owned events |
| `POST /events/:id/publish` | Organizer | Publish a draft |
| `POST /events/:id/unpublish` | Organizer | Unpublish before opening |
| `POST /events/:id/cancel` | Organizer | Cancel before opening |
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
