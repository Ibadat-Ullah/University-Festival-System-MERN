# Festival Platform API

Express 5 API using MongoDB/Mongoose, JWT authentication, bcryptjs password
hashing, Helmet, and centralized error handling.

## Setup

1. Copy `.env.example` to `.env`. Set a reachable MongoDB URI and replace the
   JWT secret and admin bootstrap token with unique random values of at least
   32 characters.
2. Install dependencies with `npm install`.
3. Start in watch mode with `npm run dev`, or use `npm start`.
4. Run database-independent backend tests with `npm test`.

The API listens on port 5000 by default. It waits for MongoDB, ensures the
default festival settings record exists, and then begins listening. Sessions
use a revocable HttpOnly JWT cookie that is Secure in production. Public
registration only creates participants. Use `POST /api/auth/bootstrap-admin`
once to create the first admin, then remove or rotate the bootstrap token.
Admins can assign `participant`, `organizer`, `admin`, and `judge` roles through
the protected `/api/users` endpoints.

Admins configure festival dates and the initial `Asia/Karachi` clock through
`PATCH /api/settings`; the end date is derived to make three consecutive days.
The clock uses minute precision and can advance only to a later date/time
through `POST /api/settings/clock/advance`. Dates lock after the first event is
published.

Event timestamps are registration-window opening and closing times, not
festival-day schedules. A window must open before it closes and close strictly
before the first festival day. Published states are derived from the simulated
clock; after a window opens, only its title and description may be edited.

API endpoints and project conventions are documented in
[`../REQUIREMENTS.md`](../REQUIREMENTS.md).

For HTTPS deployment, MongoDB Atlas setup, environment variables, and the
guarded demo seeder, see the [project README](../README.md).
