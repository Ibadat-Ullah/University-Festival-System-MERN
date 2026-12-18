# Festival Platform

Festival Platform is a MERN event-management application with a Vite/React
client and an Express/Mongoose API. It supports participants, organizers,
administrators, and judges; the festival clock and event schedules use
`Asia/Karachi`. Participant registration collects university and academic
division. Event times describe registration windows, which must close before
the first festival day.

## Project layout

- `client/` — React, Vite, Tailwind CSS, React Router, and Axios.
- `server/` — Express API, Mongoose models, authentication, and business rules.
- `REQUIREMENTS.md` — application roles, API contracts, validation, and UI rules.

## Local development

1. Copy `server\.env.example` to `server\.env` and set a local MongoDB URI,
   unique `JWT_SECRET`, and unique `ADMIN_BOOTSTRAP_TOKEN`. Do not commit the
   copied file.
2. Install the root, client, and server dependencies:

   ```powershell
   npm ci
   npm ci --prefix client
   npm ci --prefix server
   ```

3. Start the Vite and Express development servers from the project root:

   ```powershell
   npm run dev
   ```

4. Verify before submission:

   ```powershell
   npm test
   npm run lint
   npm run build
   ```

Vite serves the client on port `5173` and proxies `/api` to Express on port
`5000`. The client defaults to the relative API path `/api`; use
`client\.env.example` only when a different API base URL is needed.

## HTTPS production deployment on Vercel

The client and API are configured as **two Vercel projects from this one
repository**. In each Vercel project, select the same GitHub repository and set
its Root Directory to the corresponding folder:

| Vercel project | Root Directory | Build settings |
| --- | --- | --- |
| Frontend | `client` | `client/vercel.json` builds to `dist` and supplies the SPA fallback |
| Backend | `server` | Express entry point is `server/index.js`; `server/vercel.json` sets a 30-second function limit |

Use custom domains under the same registered domain, for example
`https://festival.example.com` for the frontend and
`https://api.example.com` for the API. Although these are separate origins, they
are same-site subdomains, which is important for the production
`SameSite=Strict` session cookie. Separate unrelated `vercel.app` domains may
prevent sign-in cookies from working in browsers. Keep both domains on HTTPS.

### Deploy the frontend

1. Import the repository into Vercel and set **Root Directory** to `client`.
2. Set the Production environment variable
   `VITE_API_BASE_URL=https://api.example.com/api`, replacing the example API
   hostname with the one assigned to your backend.
3. Assign the frontend domain, such as `festival.example.com`, and deploy.

The `VITE_API_BASE_URL` value is public client configuration, not a secret. Do
not put database credentials, tokens, or other server secrets in any `VITE_`
variable.

### Deploy the backend

1. Create a second Vercel project from the same repository and set **Root
   Directory** to `server`.
2. Assign the API domain, such as `api.example.com`.
3. Set the backend environment variables below in Vercel's Environment
   Variables settings. Set `CLIENT_URL` to the exact frontend origin, such as
   `https://festival.example.com`.
4. Deploy and check `https://api.example.com/api/health`. It should return
   `200` with `"database": "connected"`.

The first request in a warm backend function connects to MongoDB, applies the
idempotent legacy-event migration, and ensures default festival settings.
Create the first administrator using the one-time bootstrap flow. Configure
`ADMIN_BOOTSTRAP_TOKEN` only for that operation, then remove or rotate it.
Do not use demo seed credentials in production.

### Backend environment variables

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `CLIENT_URL` | Exact frontend HTTPS origin, such as `https://festival.example.com` |
| `MONGO_URI` | MongoDB Atlas SRV URI for the deployment database |
| `JWT_SECRET` | Unique random secret of at least 32 characters |
| `BCRYPT_SALT_ROUNDS` | `12` (valid range: 10–15) |
| `ADMIN_BOOTSTRAP_TOKEN` | Optional one-time bootstrap secret; unset or rotate after initial admin setup |

Production startup rejects a non-HTTPS `CLIENT_URL`. Authentication cookies
are HttpOnly, SameSite Strict, and Secure in production. The API allows
credentialed requests only from the configured `CLIENT_URL`.

### MongoDB Atlas

1. Create a dedicated Atlas database and database user with only the required
   read/write access to that database.
2. Restrict Atlas Network Access to the deployment provider's stable egress IP
   addresses. Avoid `0.0.0.0/0`.
3. Copy the Atlas `mongodb+srv://` connection string into the server's
   `MONGO_URI`. URL-encode special characters in the database user's password,
   and select the intended database in the URI.
4. Generate secrets outside the repository. For example:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
   ```

5. Set `CLIENT_URL` to the exact HTTPS frontend origin and run the API with
   `NODE_ENV=production`. For a traditional host, build and start with:

   ```powershell
   $env:VITE_API_BASE_URL = "/api"
   npm run build --prefix client
   npm start --prefix server
   ```

   Deploy `client\dist` to the HTTPS static host, configure SPA fallback to
   `index.html`, and set the API base URL to the API service.

Use `server\.env.production.example` as the production variable checklist and
the checked-in `server\.env.example` for local-development defaults. Replace
all secret placeholders in the hosting environment; never copy a real `.env`
into GitHub.

## Demo seed data

The optional seed command creates one administrator, two organizers, and eight
published events. The events include both formats and derive to `Closed`,
`Open`, and `Upcoming` at a configurable festival clock. The stored seed clock
is at least seven days before the first festival day, and the windows close
before that day. Account passwords are provided only through environment
variables; each must be different and at least 12 characters, with a maximum
of 72 UTF-8 bytes. There are no built-in passwords.

Run this only against the intended database after setting the seed variables
listed in `server\.env.example` and explicitly setting `SEED_CONFIRM=true`:

```powershell
npm run seed --prefix server
```

The seeder is additive and idempotent for its own seed records. It does not
delete data and refuses to run when it finds unrelated event records, a
conflicting seed account role, or incompatible locked festival dates. Select a
future `SEED_FESTIVAL_START_DATE` in `Asia/Karachi`. Remove `SEED_CONFIRM` and
seed passwords from the runtime environment after seeding.

## Public GitHub repository

The root `.gitignore` excludes local `.env` files, Vercel project links,
dependencies, and build output. Only the placeholder `.env.example` templates
belong in source control. Before every public push, inspect `git status` and
the staged file list; confirm that no `.env`, credentials, database exports,
or production data are staged. If a real secret was ever committed, rotate it
even after deleting it from the latest revision. Configure all production
secrets in Vercel, not GitHub or Vite client variables.
