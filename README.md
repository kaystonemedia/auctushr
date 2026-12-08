# AuctusHR

HR management for small and medium teams: employees, attendance and monitoring,
leave, payroll with Paystack payouts, performance reviews and KPIs, tasks and
documents.

It ships as:

- a web app (Next.js on Vercel),
- a Windows desktop monitor (`electron/`) that tracks work sessions, idle time
  and screenshots, and
- a browser extension for attendance (`extension/`).

## Tech stack

- Next.js 15 (App Router), React 19, TypeScript, Tailwind and shadcn/ui
- Supabase: Postgres with row-level security, Auth and Storage
- Paystack for payroll transfers
- Electron 45 for the desktop app

## Getting started

Requirements: Node 24 (see `.nvmrc`) and a Supabase project.

```bash
npm ci
cp .env.example .env    # fill in your Supabase and Paystack values
npm run dev             # http://localhost:3000
```

Set up the database by running these in the Supabase SQL editor, in order:

1. `supabase/schema.sql`
2. `supabase/protect-profile-columns.sql`
3. `supabase/protect-hr-records.sql`
4. `supabase/rate-limits.sql`

All of them are safe to run again.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm test` | Unit tests (`tests/`) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build (fails on type errors) |
| `cd electron && npm run dist` | Windows desktop installer in `electron/dist/` |

CI (`.github/workflows/ci.yml`) runs lint, tests, build and typecheck on every push.

## Deploying

The web app deploys to Vercel. Set the environment variables from
`.env.example` in the Vercel project. Keep `SUPABASE_SERVICE_ROLE_KEY` and the
Paystack keys server-only, never under a `NEXT_PUBLIC_` name.

For payroll, set the Paystack webhook URL to
`https://<your-domain>/api/webhooks/paystack`.

## More

- `CLAUDE.md`: architecture and conventions
- `SECURITY.md`: reporting security problems
- `CONTRIBUTING.md`: how to make changes
