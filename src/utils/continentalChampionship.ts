// FEI Jumping Rules 2026, articles 286.3 and 288.5 (individual championship).
export type ContinentalMark={tableC:string; secondR1:string; secondR2:string; finalR1:string; finalR2:string; finalTime1:string; finalTime2:string};
export const emptyContinentalMark=():ContinentalMark=>({tableC:'',secondR1:'',secondR2:'',finalR1:'',finalR2:'',finalTime1:'',finalTime2:''});
const terminal=new Set(['E','RET','NSP']);
const asCents=(value:string):number|null=>{
 const match=/^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(value.trim());
 return match?Number(match[1])*100+Number((match[2]??'').padEnd(2,'0')):null;
};
const score=(value:string)=>{const cents=asCents(value);return cents!==null&&cents>0?Math.ceil(cents/2):null;};
const validStatus=(v:string)=>terminal.has(v.trim().toUpperCase());
const decimal=(v:number|null)=>v===null?null:v/100;
export function calculateContinental(marks:ContinentalMark[],initialParticipants:number){
 const converted=marks.map(m=>score(m.tableC));
 const valid=converted.filter((p):p is number=>p!==null);
 const leader=valid.length?Math.min(...valid):null, worst=valid.length?Math.max(...valid):null;
 const tableComplete=Number.isInteger(initialParticipants)&&initialParticipants>0&&initialParticipants===marks.length&&leader!==null&&marks.every((m,i)=>converted[i]!==null||validStatus(m.tableC));
 const lines=marks.map((m,i)=>{
  const status=m.tableC.trim().toUpperCase();
  // Conversion is provisional until every starter has a score or confirmed status.
  const carry=leader===null?null:converted[i]!==null?converted[i]!-leader:(status==='E'||status==='RET')&&tableComplete?worst!-leader+2000:null;
  const faults=[m.secondR1,m.secondR2,m.finalR1,m.finalR2].map(asCents);
  let completed=0,total=carry;
  if(carry!==null)for(const f of faults){if(f===null)break;total=total!+f;completed++;}
  const t1=asCents(m.finalTime1),t2=asCents(m.finalTime2);
  return {i,carry:decimal(carry),faults:faults.map(decimal),total:decimal(total),completed,finalTime:t1!==null&&t2!==null&&t1>0&&t2>0?t1+t2:null,position:null as number|null};
 });
 // Final classification only for athletes that completed both rounds on both subsequent days.
 // Others remain subject to official qualification/withdrawal placing rules.
 const finished=tableComplete?lines.filter(r=>r.completed===4&&r.total!==null).sort((a,b)=>a.total!-b.total!||(a.finalTime??Infinity)-(b.finalTime??Infinity)):[];
 for(let i=0;i<finished.length;i++){
  const row=finished[i],prev=finished[i-1];
  const same=prev&&row.total===prev.total;
  // Medal ties remain for the championship jump-off. Other ties use aggregate final-round times.
  row.position=same&&(prev.position!<=3||row.finalTime===null||prev.finalTime===null||row.finalTime===prev.finalTime)?prev.position:i+1;
 }
 return {lines,tableComplete,finished,medalTie:finished.some((r,i)=>i>0&&r.position===finished[i-1].position&&r.position!<=3)};
}
