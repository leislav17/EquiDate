export type ChampionshipTieRule='shared'|'last_result'|'additional';
export type ChampionshipPair={position:number;rider:string;horse:string;club?:string|null};
export type TieEntry={order:number;rider:string;horse:string;club?:string|null;faults:number|null;seconds:number|null;status:'pending'|'scored'|'eliminated'|'retired'|'no_show'};
export type ChampionshipTieBreak={championship_id:string;tied_place:number;event_id:string;title:string;category:string;height_label:string|null;entries:TieEntry[];visible:boolean;finished:boolean;revision:string};
export const tiePairKey=(r:{rider:string;horse:string})=>JSON.stringify([r.rider,r.horse].map(s=>s.trim().normalize('NFC').toLocaleUpperCase('es-AR')));
export const tieRuleOptions:Record<ChampionshipTieRule,string>={shared:'Puesto compartido',last_result:'Mejor puesto en la final',additional:'Desempate adicional'};
export function tiedChampionshipGroups(entries:readonly ChampionshipPair[]){
 const groups=new Map<number,ChampionshipPair[]>();
 for(const entry of entries){const list=groups.get(entry.position)??[];list.push(entry);groups.set(entry.position,list);}
 return [...groups].filter(([,rows])=>rows.length>1&&new Set(rows.map(tiePairKey)).size===rows.length).sort(([a],[b])=>a-b);
}
export function seedTieEntries(entries:readonly ChampionshipPair[]):TieEntry[]{return entries.map((r,i)=>({order:i+1,rider:r.rider,horse:r.horse,club:r.club??null,faults:null,seconds:null,status:'pending'}));}
const validScore=(r:TieEntry)=>r.status==='scored'&&r.faults!=null&&Number.isFinite(r.faults)&&r.faults>=0&&r.seconds!=null&&Number.isFinite(r.seconds)&&r.seconds>0;
export function rankChampionshipTieBreak(place:number,entries:readonly TieEntry[]){
 const scored=entries.filter(validScore).sort((a,b)=>a.faults!-b.faults!||a.seconds!-b.seconds!||a.order-b.order);
 let rank=place; const ranked=scored.map((r,i)=>{if(i===0||r.faults!==scored[i-1].faults||r.seconds!==scored[i-1].seconds)rank=place+i;return {...r,rank};});
 const pending=entries.filter(r=>!validScore(r)).sort((a,b)=>Number(a.status!=='pending')-Number(b.status!=='pending')||a.order-b.order);
 return [...ranked,...pending.map(r=>({...r,rank:undefined as number|undefined}))];
}
export function applyChampionshipTieBreak(entries:readonly ChampionshipPair[],tie:Pick<ChampionshipTieBreak,'tied_place'|'entries'|'finished'>):ChampionshipPair[]|null{
 const ranked=rankChampionshipTieBreak(tie.tied_place,tie.entries);
 if(!tie.finished||ranked.some(r=>r.rank==null)||new Set(ranked.map(r=>r.rank)).size!==ranked.length)return null;
 const tied=entries.filter(r=>r.position===tie.tied_place);
 if(tied.length!==ranked.length||tied.some(r=>!ranked.some(x=>tiePairKey(r)===tiePairKey(x))))return null;
 // A saved classification must reserve consecutive positions for the tied group.
 if(entries.some(r=>r.position>tie.tied_place&&r.position<tie.tied_place+ranked.length))return null;
 return entries.map(r=>r.position===tie.tied_place?{...r,position:ranked.find(x=>tiePairKey(r)===tiePairKey(x))!.rank!}:r).sort((a,b)=>a.position-b.position);
}
