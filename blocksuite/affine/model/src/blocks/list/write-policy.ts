import type { Store } from '@blocksuite/store';
import type { Doc } from 'yjs';

import type { ListBlockModel } from './list-model.js';

export const todoAuthorityMapKey = 'todoCheckedAuthority:v1';
export const nativeTodoWriter = 'native';
export function todoViewWriter(docId: string, blockId: string) {
  return JSON.stringify([docId, blockId]);
}
function validWriter(writer: string) {
  if (writer === nativeTodoWriter) return true;
  try {
    const pair: unknown = JSON.parse(writer);
    return (
      Array.isArray(pair) &&
      pair.length === 2 &&
      pair.every(id => typeof id === 'string' && id)
    );
  } catch {
    return false;
  }
}
function map(doc: Doc) {
  return doc.share.has(todoAuthorityMapKey)
    ? doc.getMap<string>(todoAuthorityMapKey)
    : undefined;
}
export function hasTodoDocumentAuthority(doc: Doc) {
  return !!map(doc)?.size;
}
export function todoAuthorityRecords(doc: Doc) {
  return [...(map(doc)?.entries() ?? [])];
}
export function todoCheckedAuthority(model: ListBlockModel) {
  return map(model.store.spaceDoc)?.get(model.id);
}
export function todoCheckedWritable(
  model: ListBlockModel,
  writer = nativeTodoWriter
) {
  const authority = todoCheckedAuthority(model);
  return (
    !model.store.readonly &&
    model.store.getModelById(model.id) === model &&
    model.props.type === 'todo' &&
    (authority === undefined || authority === writer)
  );
}

/** The source owns policy metadata. An alias must authorize both documents,
 * then explicitly change authority with the previously observed writer. */
export function assignTodoAuthority(
  model: ListBlockModel,
  expected: string | undefined,
  writer: string | null
) {
  if (
    model.store.readonly ||
    model.store.getModelById(model.id) !== model ||
    todoCheckedAuthority(model) !== expected ||
    (writer !== null && (model.props.type !== 'todo' || !validWriter(writer)))
  )
    return false;
  const doc = model.store.spaceDoc;
  doc.transact(() => {
    if (writer === null) map(doc)?.delete(model.id);
    else doc.getMap<string>(todoAuthorityMapKey).set(model.id, writer);
  });
  return true;
}

// The typed adapter supplies a synchronous permission to update exactly one
// guarded property, never a general bypass for arbitrary updates.
const writers = new WeakMap<Store, { blockId: string; writer: string }>();
export function currentTodoWriter(store: Store, blockId: string) {
  const scoped = writers.get(store);
  return scoped?.blockId === blockId ? scoped.writer : nativeTodoWriter;
}
export function writeTodoChecked(
  model: ListBlockModel,
  expected: boolean,
  next: boolean,
  writer = nativeTodoWriter
) {
  const store = model.store;
  if (!todoCheckedWritable(model, writer) || model.props.checked !== expected)
    return false;
  if (expected === next) return true;
  store.captureSync();
  const previous = writers.get(store);
  writers.set(store, { blockId: model.id, writer });
  try {
    store.updateBlock(model, { checked: next });
    return model.props.checked === next;
  } finally {
    if (previous) writers.set(store, previous);
    else writers.delete(store);
    store.captureSync();
  }
}
