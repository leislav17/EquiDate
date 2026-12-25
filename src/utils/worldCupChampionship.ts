// FEI Jumping World Cup Final rules 2025–26, section 3 and 4.
// This calculator handles the score of finalists; eligibility/qualification remains an official decision.
import {championshipPlacementPoints} from './championshipScoring.ts';

export type WorldCupMark = {first:string; second:string; round1:string; round2:string; time2:string};
export const emptyWorldCupMark=():WorldCupMark=>({first:'',second:'',round1:'',round2:'',time2:''});
const status=new Set(['E','RET','NSP']);
const rank=(v:string,n:number)=>/^\d+$/.test(v)&&Number(v)>=1&&Number(v)<=n?Number(v):null;
const number=(v:string)=>/^\d+(?:[.,]\d+)?$/.test(v.trim())&&Number.isFinite(+v.replace(',','.'))?+v.replace(',','.'):null;
export function worldCupStagePoints(values:string[],n:number): (number|null)[] {
 if(!Number.isInteger(n)||n<1||n>1000)return values.map(()=>null);
 const ranks=values.map(v=>rank(v,n));
 const counts=new Map<number,number>();
 for(const p of ranks)if(p!==null)counts.set(p,(counts.get(p)??0)+1);
 return values.map((v,i)=>{
  if(status.has(v.toUpperCase()))return 0;
  const p=ranks[i];if(p===null)return null;
  const tied=counts.get(p)!;
  // Average the occupied positions and round half up, not the Copa de Verano shared points rule.
  const points=Array.from({length:tied},(_,k)=>championshipPlacementPoints(p+k,'participants',n));
  return points.some(x=>x===null)?null:Math.round(points.reduce<number>((s,x)=>s+(x??0),0)/tied);
 });
}
function validStage(values:string[],n:number){
 if(values.length!==n||!values.every(v=>status.has(v.toUpperCase())||rank(v,n)!==null))return false;
 const sorted=values.map(v=>rank(v,n)).filter((v):v is number=>v!==null).sort((a,b)=>a-b);
 return sorted.every((p,i)=>i>0&&p===sorted[i-1]||p===i+1);
}
export function calculateWorldCup(marks:WorldCupMark[],n:number){
 const first=worldCupStagePoints(marks.map(m=>m.first),n),second=worldCupStagePoints(marks.map(m=>m.second),n);
 const qualifiersConfirmed=validStage(marks.map(m=>m.first),n)&&validStage(marks.map(m=>m.second),n);
 const points=marks.map((_,i)=>first[i]!==null&&second[i]!==null?first[i]!+second[i]!:null);
 const leader=qualifiersConfirmed?Math.max(0,...points.map(p=>p??0)):null;
 const lines=marks.map((mark,i)=>{
  const carry=leader!==null&&points[i]!==null?Math.floor((leader-points[i]!)*0.5):null;
  const a=number(mark.round1),b=number(mark.round2),time=number(mark.time2);
  const total=carry!==null&&a!==null&&b!==null?Math.round((carry+a+b)*100)/100:null;
  return {i,first:first[i],second:second[i],points:points[i],carry,round1:a,round2:b,time,total,position:null as number|null};
 });
 const finished=lines.filter(r=>r.total!==null).sort((a,b)=>a.total!-b.total!||(a.time??Infinity)-(b.time??Infinity));
 // First place ties remain tied for the championship jump-off. Other ties use round B time.
 for(let i=0;i<finished.length;i++){
  const row=finished[i],prev=finished[i-1];
  const tiedForWin=row.total===finished[0].total;
  row.position=prev&&row.total===prev.total&&(tiedForWin||row.time===null||prev.time===null||row.time===prev.time)?prev.position:i+1;
 }
 return {lines,qualifiersConfirmed,leader,finished,tiedForFirst:finished.filter(row=>row.position===1).length>1};
}
