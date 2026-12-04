# Backend (P8)

The game talks to a `Backend` interface (`src/backend/Backend.ts`). There are two implementations:

| Implementation | Used by | Storage |
|---|---|---|
| `LocalMockBackend` | every test build today | `localStorage` in the browser |
| `SupabaseBackend` | online builds, once credentials exist | Supabase Postgres via one Edge Function |

Both run **the same rules code**: `src/backend/server/GameServer.ts` (sign-in, guest merge, offline income,
save validation, async raids, robbery notifications, funnel events) on top of a `ServerStore` interface.
The Edge Function uses a Postgres store; the mock uses a key-value store.

## Layout

- `supabase/migrations/0001_init.sql`: tables `players`, `robberies`, `raid_history`, `rooms`, `events`.
  Row-level security is on for every table. Only `rooms` is readable with the anon key (matchmaking).
  Everything else is reachable only through the Edge Function (service role).
- `supabase/functions/api/index.ts`: the single Edge Function. It routes `{ action, ... }` requests with
  `handleApi` from `src/backend/server/api.ts`.
- `supabase/functions/_shared/game.js`: generated bundle of the rules (`npm run backend:bundle`).
  CI fails if it is out of date.
- `supabase/functions/_shared/PostgresStore.ts`: the Postgres `ServerStore`.

Shop data (level, business, vault) lives inside the `players.profile` JSON, with `shop_level` and
`offline_income_enabled` copied into columns for raid matching. This replaces the separate `shops`
table in the plan: each player owns exactly one shop, so a join adds nothing yet.

## Security model

- Clients never write tables. All currency changes go through `saveProgress`, which checks rate
  limits, level skips, negative values, the vault cap, and plausible income per minute
  (`src/backend/rules.ts`).
- `signIn` returns a session token (HMAC, `SESSION_SECRET`). Every other action requires it and acts
  only on the caller's own account.
- CrazyGames users: the SDK user token (RS256 JWT) is verified against CrazyGames' public key before the
  account id is trusted. Guests can only claim `guest-…` ids; guest progress merges into the account
  on first login.
- Async raids move at most the stored vault, at most once per robber and shop every 5 minutes.

## Tested with mocks (no credentials)

`tests/unit/server.test.ts` covers: an offline shop robbed and the owner notified at next login, guest
merge, cross-account writes refused, forged and expired session tokens, RS256 platform token checks, and
the full `SupabaseBackend → handleApi → GameServer` chain with `fetch` mocked. It also loads the bundled
Edge Function module to make sure it matches the source.

**Not yet tested against a real Supabase project:** `PostgresStore.ts` and the SQL migration. That needs
a project, which waits until online multiplayer testing starts.

## Going live (later)

1. Create a Supabase project. Give the build its URL and anon key.
2. `supabase db push` (runs the migration).
3. `supabase secrets set SESSION_SECRET=<random 32+ chars>`.
4. `supabase functions deploy api`.
5. Switch `main.ts` to `SupabaseBackend` when those values are configured.
