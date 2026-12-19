import type { ResultEntry } from './results.ts';
import { competitionCategoryLabel } from './competitionCategories.ts';

export interface ResultPlaqueContext {
  eventName: string;
  className: string;
  classNumber?: string | number;
}

export function resultPlaqueData(event: ResultPlaqueContext, row: Pick<ResultEntry,'rank'|'rider'|'horse'|'category'>) {
  const rank = row.rank?.trim().match(/^([1-9]\d*)\s*(?:\.\s*)?[º°ª]?$/)?.[1];
  const rider = row.rider.trim().toLocaleUpperCase('es-AR');
  const horse = row.horse.trim().toLocaleUpperCase('es-AR');
  if (!rank || !rider || !horse) return null;
  const number = String(event.classNumber ?? '').trim();
  const title = event.className.trim();
  const classLabel = [number && `PRUEBA ${number}`, title].filter(Boolean).join(' · ');
  const slug = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
  return {
    eventName: event.eventName.trim(),
    classLabel,
    rank: `${rank}º`,
    rider,
    horse,
    category: competitionCategoryLabel(row.category).toLocaleUpperCase('es-AR'),
    filename: ['EquiDate', number && `P${slug(number)}`, slug(rider), slug(horse)].filter(Boolean).join('-') + '.png',
  };
}
type TrialPlaque = NonNullable<ReturnType<typeof resultPlaqueData>>;
export type ResultPlaque = TrialPlaque & { championship?: true };

export function championshipPosition(position: number) {
  return ['CAMPEÓN','SUBCAMPEÓN','TERCERO'][position-1] ?? `${position}°`;
}

export function championshipPlaqueData(meta: {title:string;category:string;height_label?:string|null}, row:{position:number;rider:string;horse:string}):ResultPlaque|null {
  const base=resultPlaqueData({eventName:meta.title,className:''},{rank:String(row.position),rider:row.rider,horse:row.horse});
  if(!base)return null;
  return {...base,championship:true,
    eventName:[meta.title.trim(),meta.height_label?.trim(),meta.category.trim().toLocaleUpperCase('es-AR')].filter(Boolean).join(' · '),
    rank:championshipPosition(row.position),filename:base.filename.replace('EquiDate-','EquiDate-campeonato-')};
}
