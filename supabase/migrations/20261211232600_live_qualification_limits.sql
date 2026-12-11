begin;

create table public.live_qualification_limits (
  class_id uuid primary key references public.competition_classes(id) on delete cascade,
  limits jsonb not null default '{}'::jsonb check (jsonb_typeof(limits) = 'object')
);

alter table public.live_qualification_limits enable row level security;
revoke all on table public.live_qualification_limits from public, anon, authenticated;
grant select on table public.live_qualification_limits to anon, authenticated;
grant all on table public.live_qualification_limits to service_role;
create policy live_qualification_limits_shared_read on public.live_qualification_limits
  for select to anon, authenticated using (exists (
    select 1 from public.live_result_starts s
    where s.class_id = live_qualification_limits.class_id and s.public_visible
  ));

create function public.equidate_live_qualification_limits(
  target_event uuid, target_class uuid, expected jsonb default null, proposed jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); current_limits jsonb;
begin
  perform 1 from public.competition_classes c
    join public.events e on e.id = c.event_id
    join public.external_event_assignments a on a.event_id = e.id and a.user_id = actor
    join auth.users u on u.id = actor
    join public.live_start_snapshots s on s.class_id = c.id
  where c.id = target_class and e.id = target_event and coalesce(e.discipline,'jumping')='jumping'
    and u.raw_app_meta_data->>'equidate_external' = 'true'
    and (u.banned_until is null or u.banned_until <= clock_timestamp())
    and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date <= e.end_date + 1
  for share of c,e,a,u,s;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;

  if proposed is null then
    select q.limits into current_limits from public.live_qualification_limits q where q.class_id=target_class;
    return coalesce(current_limits,'{}'::jsonb);
  end if;
  if expected is null or jsonb_typeof(proposed) is distinct from 'object' or pg_column_size(proposed) > 12000 then
    raise exception 'Cantidades inválidas' using errcode='22023';
  end if;
  if exists (select 1 from jsonb_each(proposed) item
    where item.key !~ '^[a-z0-9]{1,100}$'
      or case when jsonb_typeof(item.value)='number' then
        (item.value::numeric < 0 or item.value::numeric > 9999 or trunc(item.value::numeric) <> item.value::numeric)
        else true end) then
    raise exception 'Cantidades inválidas' using errcode='22023';
  end if;

  insert into public.live_qualification_limits(class_id) values(target_class) on conflict do nothing;
  select q.limits into current_limits from public.live_qualification_limits q where q.class_id=target_class for update;
  if current_limits is distinct from expected then raise exception 'Los cupos cambiaron' using errcode='40001'; end if;
  update public.live_qualification_limits set limits=proposed where class_id=target_class;
  return proposed;
end $$;

revoke all on function public.equidate_live_qualification_limits(uuid,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.equidate_live_qualification_limits(uuid,uuid,jsonb,jsonb) to authenticated;

commit;
