# Contributing

1. Use Node 24 (`.nvmrc`), then `npm ci` and copy `.env.example` to `.env`.
2. Run the app with `npm run dev`.
3. Before opening a pull request, run:
   - `npm test`
   - `npm run typecheck`
   - `npm run build`

   CI runs the same checks on every push.
4. Database changes go in `supabase/*.sql`, written so they can run more than
   once, and are mirrored in `supabase/schema.sql`.
5. Keep secrets out of the code and out of `NEXT_PUBLIC_` variables.

See `CLAUDE.md` for how the code is organised.
