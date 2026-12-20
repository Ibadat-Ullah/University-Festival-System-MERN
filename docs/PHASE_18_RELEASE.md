# Phase 18 - Final Integration and Release Checklist

## Automated verification

Run the complete verification command from the repository root:

```powershell
npm run verify
```

This runs the complete server test suite, frontend lint, and production frontend
build. A passing test suite validates mocked database transactions and HTTP
routes. It does not by itself verify live MongoDB Atlas, HTTPS hosting, or
browser access.

## Pre-deployment checks

1. Use `server/.env.production.example` for the hosting environment. Never copy
   a real environment file into Git.
2. Set `NODE_ENV=production`, `MONGO_URI` to a MongoDB Atlas SRV URI,
   `JWT_SECRET` to a unique secret, `CLIENT_URL` to the exact frontend HTTPS
   origin, and valid bcrypt settings.
3. Configure the frontend rewrite in `client/vercel.json` to the actual HTTPS
   API origin before deployment.
4. Use the bootstrap endpoint only to create the first administrator. Remove or
   rotate `ADMIN_BOOTSTRAP_TOKEN` after bootstrap.
5. Seed assessment accounts only through private environment variables. Do not
   place passwords in source, README files, screenshots, or issue trackers.
6. Before pushing, inspect `git status --short` and `git diff --stat`, and
   confirm no `.env`, database export, private key, or credential file is staged.

## Production smoke checks

- `GET /api/health` is public and must return HTTP 200 with the database
  connected on both frontend and backend origins.
- Anonymous protected API calls must return 401.
- Participant, organizer, judge, and administrator operations must return 403
  when used outside their role.
- A browser refresh must preserve the signed-in session through the HttpOnly
  cookie and the configured HTTPS origins.
- Public program and results pages must remain usable without authentication.
- Admin reports and audit pages must remain restricted to administrators.
- Test both the frontend Production URL and API base URL directly before
  submitting assessment access.

## Dedicated assessment access

Prepare six private accounts:

- One administrator
- Two organizers
- One participant
- Three judges

Share the accounts only through the private submission channel. Rotate all
shared passwords after assessment, and never include them in Git history,
screenshots, source comments, or public deployment documentation.

## Remaining deployment items

Live deployment is not complete until an operator supplies:

- The production frontend URL
- The production API base URL
- The MongoDB Atlas deployment
- HTTPS hosting credentials
- A GitHub remote push
- Dedicated assessment account credentials

The repository URL, final commit ID, production URLs, and deployment timestamp
must be recorded in the private submission message after the final commit and
successful production smoke checks.
