alter table public.live_start_snapshots add column if not exists finished_at timestamptz;

-- Separate the provisional completion display from result publication and data entry.
create function equidate_live_internal.manage_class_finished(
  target_event uuid, target_class uuid, mark_finished boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  finished timestamptz;
begin
  perform 1 from auth.users u
  join public.events e on e.id=target_event
  join public.competition_classes c on c.event_id=e.id and c.id=target_class
  where u.id=actor and (u.banned_until is null or u.banned_until <= clock_timestamp())
    and coalesce(e.discipline,'jumping')='jumping'
    and (u.raw_app_meta_data->'equidate_admin'='true'::jsonb
      or (u.raw_app_meta_data->>'equidate_external'='true'
        and (clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date <= e.end_date+1
        and exists (select 1 from public.external_event_assignments a
          where a.user_id=actor and a.event_id=e.id for share)))
  for share of u,e,c;
  if not found then raise exception 'Concurso no autorizado' using errcode='42501'; end if;

  if mark_finished is null then
    select s.finished_at into finished from public.live_start_snapshots s where s.class_id=target_class;
    return jsonb_build_object('started',found,'finished_at',finished);
  else
    update public.live_start_snapshots s
    set finished_at = case when mark_finished then coalesce(s.finished_at,clock_timestamp()) else null end
    where s.class_id=target_class
    returning s.finished_at into finished;
  end if;
  if not found then raise exception 'El vivo no está iniciado' using errcode='40001'; end if;
  return jsonb_build_object('started',true,'finished_at',finished);
end $$;
revoke all on function equidate_live_internal.manage_class_finished(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function equidate_live_internal.manage_class_finished(uuid,uuid,boolean) to authenticated;

create function public.equidate_live_class_finished(
  target_event uuid, target_class uuid, mark_finished boolean default null
) returns jsonb language sql security invoker set search_path = '' as $$
  select equidate_live_internal.manage_class_finished(target_event, target_class, mark_finished);
$$;
revoke all on function public.equidate_live_class_finished(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.equidate_live_class_finished(uuid,uuid,boolean) to authenticated;
