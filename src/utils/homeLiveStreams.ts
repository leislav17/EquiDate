import { getYouTubeId } from './schedule.ts';

export interface HomeStreamRow {
  event_id: string;
  day_id: string;
  arena_id: string;
  youtube_url: string | null;
  day: { event_date: string } | null;
  arena: { name: string; is_primary: boolean; sort_order: number | null } | null;
}

export type HomeLiveOption = { id: string; name: string; href: string };

export function homeLiveOptions(rows: HomeStreamRow[], eventIds: ReadonlySet<string>, today: string) {
  const grouped = new Map<string, Map<string, { option: HomeLiveOption; order: number; primary: boolean }>>();
  for (const row of rows) {
    const name = row.arena?.name?.trim();
    if (!eventIds.has(row.event_id) || row.day?.event_date !== today || !row.day_id || !row.arena_id ||
      !name || !getYouTubeId(row.youtube_url || '')) continue;
    if (!grouped.has(row.event_id)) grouped.set(row.event_id, new Map());
    grouped.get(row.event_id)!.set(row.arena_id, {
      option:{ id:row.arena_id, name, href:`#transmission/${encodeURIComponent(row.day_id)}/${encodeURIComponent(row.arena_id)}` },
      order:row.arena?.sort_order ?? (row.arena?.is_primary ? 0 : 100),
      primary:row.arena?.is_primary === true,
    });
  }
  return new Map([...grouped].map(([id, byArena]) => [id, [...byArena.values()]
    .sort((a,b)=> a.order-b.order || Number(b.primary)-Number(a.primary) || a.option.name.localeCompare(b.option.name,'es') || a.option.id.localeCompare(b.option.id))
    .map(({option})=>option)]));
}
