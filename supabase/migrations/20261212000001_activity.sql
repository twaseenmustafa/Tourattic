-- History of what people did: sign-ins, trips, joins, uploads, downloads, public links. No IPs, PINs or tokens.
create table public.activity (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  action     text not null check (action in ('sign_in', 'sign_out', 'trip_created', 'trip_deleted', 'joined', 'uploaded', 'downloaded', 'shared')),
  owner_id   uuid references public.owners (id) on delete cascade,
  trip_id    uuid references public.trips (id) on delete cascade,
  member_id  uuid references public.members (id) on delete cascade,
  detail     jsonb
);
create index activity_owner_id_idx on public.activity (owner_id);
create index activity_trip_id_created_at_idx on public.activity (trip_id, created_at);
create index activity_member_id_idx on public.activity (member_id);
alter table public.activity enable row level security;
revoke all on public.activity from anon, authenticated;
