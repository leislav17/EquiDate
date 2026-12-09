alter table public.manual_live_entries
  add column if not exists club text check (club is null or length(btrim(club)) between 1 and 300);

-- Reuse the existing live editor's authorization, assignment and snapshot locks.
-- The caller cannot pass an actor id. All changes commit in the same transaction.
create function equidate_live_internal.edit_live_entry_club(
  target_event uuid, target_class uuid, start_version uuid,
  target_position integer, target_manual uuid,
  rider_name text, horse_name text, category_name text, club_name text
) returns void language plpgsql security definer set search_path = '' as $$
declare normalized_club text := nullif(btrim(club_name), '');
begin
  if length(normalized_club) > 300 then
    raise exception 'Club inválido' using errcode = '22023';
  end if;
  perform public.equidate_edit_live_entry(
    auth.uid(), target_event, target_class, start_version,
    target_position, target_manual, rider_name, horse_name, category_name
  );
  if target_manual is not null then
    update public.manual_live_entries m set club = normalized_club
    where m.class_id = target_class and m.id = target_manual;
  else
    update public.live_start_snapshots s
    set entries = (
      select jsonb_agg(
        case when (item->>'position')::integer = target_position
          then item || jsonb_build_object('club', normalized_club)
          else item end order by ordinal
      )
      from jsonb_array_elements(s.entries) with ordinality as rows(item, ordinal)
    )
    where s.class_id = target_class and s.version_id is not distinct from start_version;
  end if;
end $$;
revoke all on function equidate_live_internal.edit_live_entry_club(uuid,uuid,uuid,integer,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function equidate_live_internal.edit_live_entry_club(uuid,uuid,uuid,integer,uuid,text,text,text,text) to authenticated;

create function public.equidate_edit_live_entry_club(
  target_event uuid, target_class uuid, start_version uuid,
  target_position integer, target_manual uuid,
  rider_name text, horse_name text, category_name text, club_name text
) returns void language sql security invoker set search_path = '' as $$
  select equidate_live_internal.edit_live_entry_club(
    target_event, target_class, start_version, target_position, target_manual,
    rider_name, horse_name, category_name, club_name
  );
$$;
revoke all on function public.equidate_edit_live_entry_club(uuid,uuid,uuid,integer,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.equidate_edit_live_entry_club(uuid,uuid,uuid,integer,uuid,text,text,text,text) to authenticated;
