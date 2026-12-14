-- Phase 1: trips, members, media index. All access goes through the Next.js server with the service role.

create table public.trips (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references public.owners (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 80),
  starts_on       date,
  ends_on         date,
  drive_folder_id text not null,
  invite_code     text not null unique check (invite_code ~ '^[a-z0-9]{10}$'),
  pin_hash        text, -- scrypt, null = no PIN
  uploads_open    boolean not null default true,
  expires_at      timestamptz,
  max_members     int check (max_members > 0),
  created_at      timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index trips_owner_id_idx on public.trips (owner_id);

create table public.members (
  id           uuid primary key default gen_random_uuid(),
  trip_id      uuid not null references public.trips (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at   timestamptz not null default now()
);
create index members_trip_id_idx on public.members (trip_id);

create table public.media (
  id             uuid primary key default gen_random_uuid(),
  trip_id        uuid not null references public.trips (id) on delete cascade,
  member_id      uuid references public.members (id) on delete set null,
  drive_file_id  text not null unique,
  name           text not null,
  mime_type      text not null,
  taken_at       timestamptz,
  original_bytes bigint not null check (original_bytes >= 0),
  stored_bytes   bigint not null check (stored_bytes >= 0),
  width          int,
  height         int,
  created_at     timestamptz not null default now()
);
create index media_trip_taken_idx on public.media (trip_id, taken_at);
create index media_member_id_idx on public.media (member_id);

alter table public.trips   enable row level security;
alter table public.members enable row level security;
alter table public.media   enable row level security;
revoke all on public.trips, public.members, public.media from anon, authenticated;
