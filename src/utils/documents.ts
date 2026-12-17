import type { CompetitionClass, DocumentItem, DocumentType } from '../types/equestrian.ts';

export const GENERAL_DOCUMENT_TYPES: readonly DocumentType[] = ['PROGRAM', 'REGULATION', 'OTHER'] as const;

export function isGeneralDocumentType(type: DocumentType): boolean {
  return type === 'PROGRAM' || type === 'REGULATION' || type === 'OTHER';
}

export function documentTypeLabel(type: DocumentType): string {
  if (type === 'PROGRAM') return 'Anteprograma';
  if (type === 'REGULATION') return 'Reglamento';
  if (type === 'OTHER') return 'Otro documento';
  return type === 'START_LIST' ? 'Listado' : 'Resultados';
}

export function documentLabel(doc: Pick<DocumentItem, 'type' | 'classId'> & { name?: string }, classes: CompetitionClass[]): string {
  if (doc.type === 'OTHER') {
    const trimmed = (doc.name || '').trim();
    return trimmed || 'Otro documento';
  }
  const label = documentTypeLabel(doc.type);
  if (isGeneralDocumentType(doc.type)) return label;
  const entry = classes.find(item => item.id === doc.classId);
  return entry ? label + ' · Prueba ' + entry.number + ' · ' + entry.name : label + ' · Pendiente de asignar';
}

export function documentAssociation(type: DocumentType, classId: string | null | undefined, eventId: string, classes: CompetitionClass[]) {
  if (isGeneralDocumentType(type)) return { classId: null, eventDate: null };
  const entry = classes.find(item => item.id === classId && item.eventId === eventId);
  if (!entry) throw new Error('Seleccioná la prueba a la que pertenece el documento.');
  return { classId: entry.id, eventDate: entry.date };
}


export function sameDocumentOrderGroup(a: DocumentItem, b: DocumentItem) {
  return a.eventId === b.eventId && a.type === b.type && (a.eventDate ?? null) === (b.eventDate ?? null);
}

/** The visible preview keeps other document groups in their original slots. */
export function previewDocumentMove(documents: DocumentItem[], id: string, targetId: string): DocumentItem[] {
  const source = documents.find(doc => doc.id === id);
  if (!source || id === targetId) return documents;
  const group = documents.filter(doc => sameDocumentOrderGroup(source, doc));
  const from = group.indexOf(source);
  const to = group.findIndex(doc => doc.id === targetId);
  if (to < 0) return documents;
  group.splice(from, 1);
  group.splice(to, 0, source);
  let index = 0;
  return documents.map(doc => sameDocumentOrderGroup(source, doc) ? group[index++] : doc);
}

/** Swap with each neighbor along the way, using the existing group-scoped atomic swap. */
export function documentMovePath(documents: DocumentItem[], id: string, targetId: string): string[] {
  const source = documents.find(doc => doc.id === id);
  if (!source || id === targetId) return [];
  const group = documents.filter(doc => sameDocumentOrderGroup(source, doc)).sort((a, b) => a.order - b.order);
  const from = group.indexOf(source);
  const to = group.findIndex(doc => doc.id === targetId);
  if (to < 0) return [];
  return (from < to ? group.slice(from + 1, to + 1) : group.slice(to, from).reverse()).map(doc => doc.id);
}
