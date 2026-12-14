-- Rate limits live in the database, so they survive restarts and hold across many server instances.
create table public.rate_limits (
  key       text primary key, -- keyed hash, never a readable IP address
  hits      int not null,
  resets_at timestamptz not null
);
create index rate_limits_resets_at_idx on public.rate_limits (resets_at);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- True while the key is under its limit. Counts this call only when p_record is true. Atomic under concurrency.
create function public.rate_hit(p_key text, p_max int, p_window_seconds int, p_record boolean default true)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if not p_record then
    return not exists (select 1 from public.rate_limits where key = p_key and resets_at > now() and hits >= p_max);
  end if;
  if random() < 0.01 then
    delete from public.rate_limits where key in (
      select key from public.rate_limits where resets_at < now() limit 1000 for update skip locked
    );
  end if;
  insert into public.rate_limits as r (key, hits, resets_at)
  values (p_key, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set hits      = case when r.resets_at <= now() then 1 else r.hits + 1 end,
        resets_at = case when r.resets_at <= now() then excluded.resets_at else r.resets_at end
    where r.resets_at <= now() or r.hits < p_max;
  return found;
end;
$$;
revoke all on function public.rate_hit(text, int, int, boolean) from public, anon, authenticated;
grant execute on function public.rate_hit(text, int, int, boolean) to service_role;

-- The member limit is enforced here: counting in the app lets simultaneous joins slip past it.
create function public.enforce_member_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cap int;
begin
  select max_members into cap from public.trips where id = new.trip_id;
  if cap is not null then
    perform 1 from public.trips where id = new.trip_id for update;
    if (select count(*) from public.members where trip_id = new.trip_id) >= cap then
      raise exception 'trip_full';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_member_limit() from public, anon, authenticated;
create trigger members_limit before insert on public.members
  for each row execute function public.enforce_member_limit();
