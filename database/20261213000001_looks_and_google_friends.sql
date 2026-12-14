-- The ticket picture of a trip. 'photo' = the maker's own photo, which they chose to show to everyone with the link.
alter table public.trips
  add column look text not null default 'hills' check (look in ('hills', 'sea', 'city', 'photo')),
  add column cover_media_id uuid references public.media (id) on delete set null;
create index trips_cover_media_id_idx on public.trips (cover_media_id);

-- Friends can join with Google too. They give only name and email, so they have no Drive token.
alter table public.owners alter column refresh_token_enc drop not null;
alter table public.members add column owner_id uuid references public.owners (id) on delete set null;
alter table public.members add constraint members_trip_id_owner_id_key unique (trip_id, owner_id);
create index members_owner_id_idx on public.members (owner_id);

-- First photo of each trip, for trip cards without a chosen cover.
create view public.trip_first_media with (security_invoker = true) as
  select distinct on (trip_id) trip_id, id
  from public.media
  where mime_type like 'image/%'
  order by trip_id, taken_at, id;
revoke all on public.trip_first_media from anon, authenticated;
grant select on public.trip_first_media to service_role;

alter table public.activity drop constraint activity_action_check;
alter table public.activity add constraint activity_action_check
  check (action in ('sign_in', 'sign_out', 'trip_created', 'trip_deleted', 'joined', 'uploaded', 'downloaded', 'shared', 'photo_deleted'));
