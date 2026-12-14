-- Totals are summed in the database: the Data API returns at most 1000 rows, so summing in JS undercounts big trips.
create view public.media_totals with (security_invoker = true) as
  select trip_id, member_id, count(*) as files, sum(stored_bytes) as stored_bytes, sum(original_bytes) as original_bytes
  from public.media
  group by trip_id, member_id;
revoke all on public.media_totals from anon, authenticated;

-- Newer Supabase projects do not grant new tables to any API role, so give the server's role access explicitly.
grant select, insert, update, delete on public.owners, public.trips, public.members, public.media, public.activity to service_role;
grant select on public.media_totals to service_role;
