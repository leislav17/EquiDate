import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.117.2';
import { isLiveAdmin } from '../_shared/live-access.ts';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const reply=(body:object,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const isCurrent=(end:string)=>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(end))return false;
  const next=new Date(`${end}T00:00:00Z`);
  if(Number.isNaN(next.getTime())||next.toISOString().slice(0,10)!==end)return false;
  next.setUTCDate(next.getUTCDate()+1);
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const part=(type:string)=>parts.find(p=>p.type===type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`<=next.toISOString().slice(0,10);
};
Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
  if(req.method!=='POST')return reply({error:'Método no permitido.'},405);
  const url=Deno.env.get('SUPABASE_URL')!;
  const client=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:req.headers.get('Authorization')||''}},auth:{persistSession:false}});
  const {data:auth,error:authError}=await client.auth.getUser();
  if(authError||!auth.user)return reply({error:'Sesión inválida.'},401);
  const adminLive=isLiveAdmin(auth.user.app_metadata);
  if((!adminLive&&auth.user.app_metadata?.equidate_external!==true)||(auth.user.banned_until&&new Date(auth.user.banned_until).getTime()>Date.now()))return reply({error:'Acceso denegado.'},403);
  let body;try{body=await req.json();}catch{return reply({error:'Datos inválidos.'},400);}
  if(typeof body.eventId!=='string')return reply({error:'Concurso inválido.'},400);
  const service=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  if(body.action==='set'){
    if(typeof body.classId!=='string'||typeof body.qualified!=='boolean'||(body.manualId!=null&&typeof body.manualId!=='string')||(body.position!=null&&!Number.isInteger(body.position))||(body.startVersionId!=null&&typeof body.startVersionId!=='string'))return reply({error:'Datos inválidos.'},400);
    const {error}=await service.rpc('equidate_set_second_round_qualification',{actor:auth.user.id,target_event:body.eventId,target_class:body.classId,start_version:body.startVersionId||null,target_position:body.position??null,target_manual:body.manualId??null,qualified:body.qualified});
    return error?reply({error:'No se pudo actualizar la selección.'},403):reply({success:true});
  }
  if(body.action==='list'){
    const eventResult = adminLive
      ? await service.from('events').select('id,end_date,discipline').eq('id',body.eventId).maybeSingle()
      : await service.from('external_event_assignments').select('event:events(id,end_date,discipline)').eq('user_id',auth.user.id).eq('event_id',body.eventId).maybeSingle();
    const event = eventResult.data && ('event' in eventResult.data ? eventResult.data.event : eventResult.data);
    if(eventResult.error||!event||(!adminLive&&!isCurrent(event.end_date))||(event.discipline&&event.discipline!=='jumping'))return reply({error:'Concurso no autorizado.'},403);
    const classScope = body.classId;
    if (classScope !== undefined && (typeof classScope !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(classScope))) {
      return reply({error:'Prueba inválida.'},400);
    }
    const classesQuery = service.from('competition_classes').select('id,live_format').eq('event_id',body.eventId);
    if (classScope !== undefined) classesQuery.eq('id',classScope);
    const result = await classesQuery;
    if(result.error)return reply({error:'No se pudieron consultar las pruebas.'},500);
    const ids=(result.data??[]).map((c:{id:string})=>c.id);
    if(!ids.length)return reply({classes:[],qualifiers:[]});
    const selected=await service.from('live_second_round_qualifiers').select('class_id,entry_key').in('class_id',ids);
    return selected.error?reply({error:'No se pudo consultar la selección.'},500):reply({classes:result.data,qualifiers:selected.data});
  }
  return reply({error:'Operación inválida.'},400);
});
