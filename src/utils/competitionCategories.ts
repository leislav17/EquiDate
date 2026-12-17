/** Normalize only known competition labels. Preserve unfamiliar labels and tiers. */
const pairs: [string,string[]][] = [
  ['Primera',['1ra','1era','1a']],
  ['Segunda',['2da','2nda','2a']],
  ['Tercera',['3ra','3era','3a','ter']],
  ['Iniciados',['inic','ini','iniciado']],
  ['Iniciados Mayor',['ima']],
  ['Iniciados Menor',['ime']],
  ['Escuela',['esc']],
  ['Escuela Mayor',['ema']],
  ['Escuela Menor',['eme']],
  ['Amateur',['ama','amat','amt']],
  ['Pony',['poni','ponis','ponies']],
  ['Caballos Nuevos',['cn','caballo nuevo','caballos nuevo']],
  ['Prejunior',['pre junior','pre-junior']],
  ['U25',['u 25','sub25']],
];
for (const [label, prefixes] of [
  ['Tercera',['tercera','ter','3','3a','3ra','3era']],
  ['Escuela',['escuela','esc','e']],
  ['Iniciados',['iniciados','iniciado','inic','ini','i']],
] as [string,string[]][]) {
  for (const [tier,suffixes] of [['Mayor',['mayor','mayores','may','my']],['Menor',['menor','menores','men','mn','min']]] as [string,string[]][]) {
    pairs.push([`${label} ${tier}`,prefixes.flatMap(p=>suffixes.map(s=>p+s))]);
  }
}
const key = (value:string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
 .replace(/^([123])\s*[.°ºª]+(?=\s|[a-z]|$)/,'$1a').replace(/[\s._-]+/g,'');
const names = new Map(pairs.flatMap(([label, aliases])=>[label,...aliases].map(alias=>[key(alias),label] as const)));
export function competitionCategoryLabel(value:string|null|undefined):string {
  const display=value?.trim() ?? '';
  return names.get(key(display)) ?? display;
}
