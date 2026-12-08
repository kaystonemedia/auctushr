# Security

## Reporting a problem

Please do not open a public issue for security problems. Email
info@kaystonemedia.com with what you found, how to reproduce it and what it could
affect. We will confirm receipt and keep you updated while we fix it.

## How the app is protected

- Data lives in Supabase. Browser access goes through row-level security
  (`supabase/schema.sql`, `supabase/protect-*.sql`); server routes use the
  service-role key and check the user's role with `lib/api-auth.ts`.
- Payroll payouts are admin-only and always pay the account on the employee's
  profile, never one sent by the browser.
- Secrets are server-only environment variables. Anything starting with
  `NEXT_PUBLIC_` is visible to browsers.
- The desktop app accepts a sign-in only for a login it started (one-time state),
  stores its tokens encrypted and opens only https links.
