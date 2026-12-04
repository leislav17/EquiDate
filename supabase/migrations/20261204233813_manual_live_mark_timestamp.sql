-- Keep the save time used by the read-only OBS scoreboard consistent for manual entries.
-- Deliberately leave historical marks without a known save time untouched.
alter table public.manual_live_entries add column if not exists updated_at timestamptz;

create or replace function public.equidate_stamp_manual_live_mark()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.updated_at := case when new.time_seconds is not null then pg_catalog.clock_timestamp() end;
  elsif (old.obstacle_faults, old.time_seconds, old.phase2_faults, old.phase2_seconds)
      is distinct from (new.obstacle_faults, new.time_seconds, new.phase2_faults, new.phase2_seconds)
      or (old.updated_at is null and new.time_seconds is not null) then
    new.updated_at := case when new.time_seconds is not null then pg_catalog.clock_timestamp() end;
  else
    new.updated_at := old.updated_at;
  end if;
  return new;
end $$;

revoke execute on function public.equidate_stamp_manual_live_mark() from public, anon, authenticated;
create trigger stamp_manual_live_mark before insert or update on public.manual_live_entries
for each row execute function public.equidate_stamp_manual_live_mark();
