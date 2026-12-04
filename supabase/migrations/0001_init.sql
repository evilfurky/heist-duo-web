-- Heist Duo web backend (P8). All writes go through the `api` Edge Function using the service
-- role; clients never write tables directly. Row-level security is on for every table and only
-- `rooms` is readable by the anon key (matchmaking list).
--
-- Times are stored as epoch milliseconds (bigint) to match the shared game rules code.

create table if not exists players (
  id text primary key,                       -- 'cg-<crazygames user id>' or 'guest-<random>'
  cg_user_id text unique,
  display_name text not null default 'Player',
  profile jsonb not null,                    -- cash, bank, shop level/business/vault, weapons, ammo, cars, quests, stats
  shop_level int not null default 1,         -- copied out of profile for raid matching
  offline_income_enabled boolean not null default true,
  last_saved_at bigint not null,
  last_income_tick bigint not null,
  last_seen bigint not null,
  created_at bigint not null,
  protected_until bigint not null default 0,
  save_times bigint[] not null default '{}'
);
create index if not exists players_raid_idx on players (shop_level, protected_until) where offline_income_enabled;

create table if not exists robberies (
  id text primary key,
  owner_id text not null references players(id) on delete cascade,
  robber_ids text[] not null,
  robber_names text[] not null,
  amount bigint not null check (amount >= 0),
  created_at bigint not null,
  seen_by_owner boolean not null default false
);
create index if not exists robberies_owner_unseen_idx on robberies (owner_id) where not seen_by_owner;

create table if not exists raid_history (
  robber_id text not null,
  owner_id text not null,
  at bigint not null,
  primary key (robber_id, owner_id)
);

create table if not exists rooms (
  id text primary key,
  host_peer text not null,
  version text not null,
  region text,
  slots_free int not null check (slots_free >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists rooms_open_idx on rooms (version, slots_free, updated_at);

create table if not exists events (
  id bigserial primary key,
  account_id text not null,
  name text not null,
  props jsonb,
  at bigint not null
);
create index if not exists events_name_at_idx on events (name, at);

alter table players enable row level security;
alter table robberies enable row level security;
alter table raid_history enable row level security;
alter table rooms enable row level security;
alter table events enable row level security;

-- Matchmaking: anyone may list rooms updated in the last minute. Writes go through the API.
drop policy if exists rooms_read on rooms;
create policy rooms_read on rooms for select to anon, authenticated using (updated_at > now() - interval '60 seconds');
