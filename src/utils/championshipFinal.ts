export const podiumPlaces = [
  ['champion','Campeón'], ['runner_up','Subcampeón'], ['third','Tercero'],
] as const;
export type PodiumPlace = typeof podiumPlaces[number][0];
export type PodiumSelection = Partial<Record<PodiumPlace,string>>;

export function togglePodiumPlace(selection: PodiumSelection, place: PodiumPlace, key: string, checked: boolean): PodiumSelection {
  const next={...selection};
  if(!checked){
    if(next[place]===key)delete next[place];
    return next;
  }
  for(const [role] of podiumPlaces)if(next[role]===key)delete next[role];
  next[place]=key;
  return next;
}

export function podiumReady(selection: PodiumSelection) {
  const keys=podiumPlaces.map(([place])=>selection[place]);
  return keys.every(Boolean)&&new Set(keys).size===podiumPlaces.length;
}
