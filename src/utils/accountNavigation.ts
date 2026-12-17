export const adminModules = {
  contests: { title: 'Gestionar concursos', url: '/admin/concursos' },
  roster: { title: 'Padrón', url: '/admin/padron' },
  catalogs: { title: 'Catálogos de pruebas', url: '/admin/catalogos' },
  users: { title: 'Usuarios externos', url: '/admin/usuarios' },
  info: { title: 'Gestionar información útil', url: '/admin/informacion-util' },
  sponsors: { title: 'Gestionar sponsors', url: '/admin/sponsors' },
} as const;

export type AccountRole = 'admin' | 'external' | 'roster-editor';
export type ExternalSection = 'transmisiones' | 'resultados';
export const externalSections = {
  resultados: 'Resultados en vivo',
  transmisiones: 'Gestionar transmisiones',
} as const;

export function accountRole(isAdmin:boolean, claims?:Record<string,unknown>):AccountRole|null {
  // Match the app router: only a verified admin gets admin navigation.
  if (isAdmin) return 'admin';
  if (claims?.equidate_external === true) return 'external';
  if (claims?.equidate_roster_editor === true) return 'roster-editor';
  return null;
}

export function externalContestUrl(eventId?:string, section?:ExternalSection) {
  const params = new URLSearchParams();
  if (eventId) params.set('externalEvent',eventId);
  if (section) params.set('section',section);
  return '/admin/mis-concursos' + (params.size ? '?' + params.toString() : '');
}

export function externalSection(search:string):ExternalSection|undefined {
  const section=new URLSearchParams(search).get('section');
  return section==='resultados'||section==='transmisiones' ? section : undefined;
}

export function supportsExternalSection(section:ExternalSection|undefined, discipline?:string|null) {
  return section!=='resultados' || !discipline || discipline==='jumping';
}

export function accountModules(role:AccountRole|null):ReadonlyArray<{title:string;url:string}> {
  if (role==='admin') return [{title:'Panel de administración',url:'/admin'},...Object.values(adminModules)];
  if (role==='roster-editor') return [adminModules.roster];
  if (role==='external') return [
    {title:'Mis concursos',url:externalContestUrl()},
    {title:externalSections.resultados,url:externalContestUrl(undefined,'resultados')},
    {title:externalSections.transmisiones,url:externalContestUrl(undefined,'transmisiones')},
  ];
  return [];
}
