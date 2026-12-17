import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DocumentItem } from '../src/types/equestrian.ts';
import { documentMovePath, previewDocumentMove } from '../src/utils/documents.ts';

const doc = (id: string, order: number, fields: Partial<DocumentItem> = {}): DocumentItem => ({
  id, order, eventId: 'event', name: id, type: 'START_LIST', mimeType: 'application/pdf',
  eventDate: '2027-01-01', createdAt: '', updatedAt: '', fileUrl: '',
  ...fields,
});

test('moving across multiple same-group files preserves their relative order and leaves other groups in place', () => {
  const list = [doc('a', 1), doc('other', 2, { type: 'PROGRAM' }), doc('b', 3), doc('c', 4), doc('d', 5)];
  assert.deepEqual(previewDocumentMove(list, 'a', 'd').map(row => row.id), ['b', 'other', 'c', 'd', 'a']);
  assert.deepEqual(documentMovePath(list, 'a', 'd'), ['b', 'c', 'd']);
  assert.deepEqual(documentMovePath(list, 'd', 'a'), ['c', 'b', 'a']);
  assert.equal(previewDocumentMove(list, 'a', 'other'), list);
  assert.deepEqual(documentMovePath(list, 'a', 'other'), []);
  assert.deepEqual(documentMovePath(list, 'a', 'a'), []);
});

test('same day and type are insufficient across events and same type is insufficient across days', () => {
  const list = [doc('a', 1), doc('tomorrow', 2, { eventDate: '2027-01-02' }), doc('other-event', 3, { eventId: 'another' })];
  assert.deepEqual(documentMovePath(list, 'a', 'tomorrow'), []);
  assert.deepEqual(documentMovePath(list, 'a', 'other-event'), []);
  assert.equal(previewDocumentMove(list, 'a', 'tomorrow'), list);
});
