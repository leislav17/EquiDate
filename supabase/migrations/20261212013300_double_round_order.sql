begin;
-- Independent from live_combined_order and from either phase's marks.
create table public.live_double_round_order (
  class_id uuid primary key references public.live_start_snapshots(class_id) on delete cascade,
  start_version_id uuid,
  entries text[] not null default '{}',
  revision integer not null default 0,
  constraint live_double_round_order_size check (cardinality(entries)<=1500)
);
alter table public.live_double_round_order enable row level security;
revoke all on public.live_double_round_order from public,anon,authenticated;
grant select on public.live_double_round_order to anon,authenticated;
create policy live_double_round_order_shared on public.live_double_round_order for select to anon,authenticated
  using (exists (
    select 1 from public.live_result_starts r join public.live_start_snapshots s on s.class_id=r.class_id
    where r.class_id=live_double_round_order.class_id and r.public_visible
      and s.version_id is not distinct from live_double_round_order.start_version_id
  ));

create function equidate_live_internal.manage_double_round_order(
  target_class uuid,start_version uuid,expected_revision integer,new_entries text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid(); current_order text[]; current_revision integer;
  snapshot jsonb; mode text;
begin
  select coalesce(c.catalog->'definition'->>'behavior',
    case when c.live_format='double_round' or concat_ws(' ',c.name,c.description) ~* '\m(dr|doble recorrido)\M' then 'DR' end)
    into mode
  from public.competition_classes c join public.events e on e.id=c.event_id
    join public.external_event_assignments a on a.event_id=e.id and a.user_id=actor
    join auth.users u on u.id=actor
  where c.id=target_class and coalesce(e.discipline,'jumping')='jumping'
    and u.raw_app_meta_data->>'equidate_external'='true'
    and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date<=e.end_date+1
  for share of c,e,a,u;
  if not found or mode is distinct from 'DR' then raise exception 'Prueba no autorizada' using errcode='42501'; end if;

  select s.entries into snapshot from public.live_start_snapshots s
    where s.class_id=target_class and s.version_id is not distinct from start_version
    for update;
  if not found then raise exception 'El listado cambió' using errcode='40001'; end if;
  select entries,revision into current_order,current_revision from public.live_double_round_order d
    where d.class_id=target_class and d.start_version_id is not distinct from start_version;
  current_order:=coalesce(current_order,'{}');
  current_revision:=coalesce(current_revision,0);
  if new_entries is null then return jsonb_build_object('entries',current_order,'revision',current_revision); end if;
  if expected_revision is distinct from current_revision then raise exception 'Otra sesión cambió el orden' using errcode='40001'; end if;

  if cardinality(new_entries)>1500 or array_ndims(new_entries)>1 or array_position(new_entries,null::text) is not null
     or (select count(distinct k) from unnest(new_entries) as keys(k))<>cardinality(new_entries)
     or exists (
       select 1 from unnest(new_entries) as keys(k)
       where not exists (
          select 1 from public.live_second_round_qualifiers q where q.class_id=target_class and
          ((k ~ '^m:[0-9a-f-]{36}$' and q.entry_key=k and exists(
             select 1 from public.manual_live_entries m where m.class_id=target_class and 'm:'||m.id::text=k))
           or (k ~ '^p:[1-9][0-9]{0,8}$' and q.entry_key='p:'||start_version::text||':'||substring(k from 3) and exists(
             select 1 from jsonb_array_elements(snapshot) part where part->>'position'=substring(k from 3))))
       )
     ) then raise exception 'El orden puede incluir solo binomios del segundo recorrido' using errcode='22023'; end if;

  insert into public.live_double_round_order(class_id,start_version_id,entries,revision)
  values(target_class,start_version,new_entries,current_revision+1)
  on conflict(class_id) do update set start_version_id=excluded.start_version_id,entries=excluded.entries,revision=excluded.revision;
  return jsonb_build_object('entries',new_entries,'revision',current_revision+1);
end $$;
revoke all on function equidate_live_internal.manage_double_round_order(uuid,uuid,integer,text[]) from public,anon,authenticated;
grant execute on function equidate_live_internal.manage_double_round_order(uuid,uuid,integer,text[]) to authenticated;
create function public.equidate_double_round_order(target_class uuid,start_version uuid,expected_revision integer default null,new_entries text[] default null)
returns jsonb language sql security invoker set search_path='' as $$
  select equidate_live_internal.manage_double_round_order(target_class,start_version,expected_revision,new_entries)
$$;
revoke all on function public.equidate_double_round_order(uuid,uuid,integer,text[]) from public,anon,authenticated;
grant execute on function public.equidate_double_round_order(uuid,uuid,integer,text[]) to authenticated;

commit;
