export type LiveTrackState='active'|'maintenance'|'stopped';
export function isLiveTrackState(value:unknown):value is LiveTrackState {
  return value==='active'||value==='maintenance'||value==='stopped';
}
export function liveTrackStateLabel(value:LiveTrackState):string {
  if(value==='stopped') return 'Prueba detenida';
  if(value==='maintenance') return 'Acondicionamiento de pista';
  return '';
}
