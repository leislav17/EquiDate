alter table public.sponsors add column category_ids uuid[] not null default '{}';
update public.sponsors set category_ids = array[category_id] where category_id is not null;

create index sponsors_category_ids_idx on public.sponsors using gin (category_ids);

create function equidate_private.sync_sponsor_categories()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  category_count integer;
begin
  -- Accept writes from the previous editor during rollout.
  if tg_op = 'INSERT' and cardinality(new.category_ids) = 0 and new.category_id is not null then
    new.category_ids := array[new.category_id];
  elsif tg_op = 'UPDATE' and new.category_ids = old.category_ids
    and new.category_id is distinct from old.category_id then
    new.category_ids := array_remove(old.category_ids, old.category_id);
    if new.category_id is not null then
      new.category_ids := array_prepend(new.category_id, array_remove(new.category_ids, new.category_id));
    end if;
  end if;

  select coalesce(array_agg(id order by first_position), '{}'::uuid[])
  into new.category_ids
  from (
    select id, min(position) as first_position
    from unnest(new.category_ids) with ordinality as selection(id, position)
    group by id
  ) normalized;

  select count(*) into category_count
  from (
    select id from public.sponsor_categories
    where id = any(new.category_ids)
    for key share
  ) existing;
  if category_count <> cardinality(new.category_ids) then
    raise exception 'Una categoría de sponsor ya no está disponible' using errcode = '23503';
  end if;

  new.category_id := new.category_ids[1];
  return new;
end $$;

create trigger sync_sponsor_categories
before insert or update of category_id, category_ids on public.sponsors
for each row execute function equidate_private.sync_sponsor_categories();

create function equidate_private.remove_sponsor_category_assignments()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.sponsors
  set category_ids = array_remove(category_ids, old.id)
  where category_ids @> array[old.id];
  return old;
end $$;

create trigger remove_sponsor_category_assignments
before delete on public.sponsor_categories
for each row execute function equidate_private.remove_sponsor_category_assignments();
