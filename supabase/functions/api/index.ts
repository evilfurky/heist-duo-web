// deno-lint-ignore-file
// The single Heist Duo API Edge Function (P8). Routes { action, ...args } to the shared game
// rules in _shared/game.js (bundled from src/backend/server by `npm run backend:bundle`).
//
// Secrets (set with `supabase secrets set`): SESSION_SECRET.
// Provided by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { GameServer, handleApi, verifyCrazyGamesToken } from '../_shared/game.js';
import { PostgresStore } from '../_shared/PostgresStore.ts';

const CG_PUBLIC_KEY_URL = 'https://sdk.crazygames.com/publicKey.json';
let cgKey: { pem: string; at: number } | null = null;

async function crazyGamesKey(force = false): Promise<string> {
  if (!force && cgKey && Date.now() - cgKey.at < 3_600_000) return cgKey.pem;
  const res = await fetch(CG_PUBLIC_KEY_URL);
  const json = await res.json();
  cgKey = { pem: json.publicKey, at: Date.now() };
  return cgKey.pem;
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-session',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const deps = {
  server: new GameServer(new PostgresStore(db)),
  sessionSecret: Deno.env.get('SESSION_SECRET')!,
  // CrazyGames docs: cache the public key, and fetch it again when a verify fails (key rotation).
  verifyPlatformToken: async (token: string) =>
    ((await verifyCrazyGamesToken(token, await crazyGamesKey(), Date.now()))
      ?? (await verifyCrazyGamesToken(token, await crazyGamesKey(true), Date.now())))?.userId ?? null,
  now: () => Date.now(),
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'method' });
  let body: any;
  try { body = await req.json(); } catch { return json(400, { error: 'json' }); }
  const r = await handleApi(deps, body, req.headers.get('x-session'));
  return json(r.status, r.body);
});
