begin;
-- One transaction replaces the qualifiers and seeds the separate second-round order.
create function equidate_live_internal.confirm_double_round_cut(
  target_class uuid,start_version uuid,expected_revision integer,new_entries text[]
) returns jsonb language plpgsql security definer set search_path='' as $$
declare state jsonb; snapshot jsonb; finished timestamptz;
begin
  -- Reuse DR authorization, current snapshot lock, and revision semantics.
  state:=equidate_live_internal.manage_double_round_order(target_class,start_version,null,null);
  if expected_revision is distinct from (state->>'revision')::integer then
    raise exception 'Otro operador cambió la selección' using errcode='40001';
  end if;
  if new_entries is null or cardinality(new_entries) not between 1 and 1500
     or array_ndims(new_entries)<>1 or array_position(new_entries,null::text) is not null
     or (select count(distinct k) from unnest(new_entries) as t(k))<>cardinality(new_entries) then
    raise exception 'Selección inválida' using errcode='22023';
  end if;
  select s.entries,s.finished_at into snapshot,finished from public.live_start_snapshots s where s.class_id=target_class;
  if finished is not null or exists (
    select 1 from public.provisional_live_results r where r.class_id=target_class and r.start_version_id=start_version and (r.phase2_faults is not null or r.phase2_seconds is not null)
    union all select 1 from public.manual_live_entries m where m.class_id=target_class and (m.phase2_faults is not null or m.phase2_seconds is not null)
    union all select 1 from public.live_result_outcomes o where o.class_id=target_class and o.part=2
  ) then
    raise exception 'Ya se cargó el segundo recorrido' using errcode='55000';
  end if;
  if exists (
    select 1 from unnest(new_entries) as t(k)
    where not (
      (k ~ '^p:[1-9][0-9]{0,8}$' and exists (
        select 1 from public.provisional_live_results r
        where r.class_id=target_class and r.start_version_id=start_version and 'p:'||r.position=k
          and r.obstacle_faults is not null and r.time_seconds is not null
          and exists (select 1 from jsonb_array_elements(snapshot) j where j->>'position'=r.position::text)
          and not exists (select 1 from public.live_tracking l where l.class_id=target_class and l.start_version_id=start_version and r.position=any(l.no_shows))
      )) or (k ~ '^m:[0-9a-f-]{36}$' and exists (
        select 1 from public.manual_live_entries m
        where m.class_id=target_class and 'm:'||m.id=k
          and m.obstacle_faults is not null and m.time_seconds is not null
          and not exists (select 1 from public.manual_live_tracking l where l.class_id=target_class and m.id=any(l.no_shows))
      ))
    ) or exists (
      select 1 from public.live_result_outcomes o
      where o.class_id=target_class and o.part=1 and o.entry_key=k
    )
  ) then raise exception 'La selección incluye un recorrido inicial sin resultado válido' using errcode='22023'; end if;

  delete from public.live_second_round_qualifiers q where q.class_id=target_class;
  insert into public.live_second_round_qualifiers(class_id,entry_key)
    select target_class,case when k like 'p:%' then 'p:'||start_version::text||':'||substring(k from 3) else k end
    from unnest(new_entries) t(k);
  return equidate_live_internal.manage_double_round_order(target_class,start_version,expected_revision,new_entries);
end $$;
revoke all on function equidate_live_internal.confirm_double_round_cut(uuid,uuid,integer,text[]) from public,anon,authenticated;
grant execute on function equidate_live_internal.confirm_double_round_cut(uuid,uuid,integer,text[]) to authenticated;
create function public.equidate_confirm_double_round_cut(
  target_class uuid,start_version uuid,expected_revision integer,new_entries text[]
) returns jsonb language sql security invoker set search_path='' as $$
  select equidate_live_internal.confirm_double_round_cut(target_class,start_version,expected_revision,new_entries)
$$;
revoke all on function public.equidate_confirm_double_round_cut(uuid,uuid,integer,text[]) from public,anon,authenticated;
grant execute on function public.equidate_confirm_double_round_cut(uuid,uuid,integer,text[]) to authenticated;
commit;
