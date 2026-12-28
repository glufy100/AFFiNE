import type { Doc, Map as YMap } from 'yjs';

import type { DatabaseBlockModel } from './database-model.js';

/**
 * Canonical database-cell identity. The source document owns the lock;
 * a linked representation never persists the cell's value or policy.
 *
 * Keep authority metadata separate from the native cell value so replacing
 * a scalar doesn't silently erase the policy.
 */
export const databaseAuthorityMapKey = 'databaseCellAuthority:v1';

export function databaseCellKey(
  databaseId: string,
  rowId: string,
  columnId: string
) {
  return JSON.stringify([databaseId, rowId, columnId]);
}

export function databaseViewWriter(docId: string, blockId: string) {
  return JSON.stringify([docId, blockId]);
}

export function nativeDatabaseViewWriter(
  docId: string,
  blockId: string,
  viewId: string
) {
  return JSON.stringify([docId, blockId, 'native-view', viewId]);
}

export function databaseDetailWriter(docId: string, blockId: string) {
  return JSON.stringify([docId, blockId, 'native-detail']);
}

function documentMap(doc: Doc) {
  if (!doc?.share.has(databaseAuthorityMapKey)) return;
  return doc.getMap<string>(databaseAuthorityMapKey);
}

function authorityMap(model: DatabaseBlockModel) {
  return documentMap(model.store.spaceDoc);
}

export function databaseAuthorityCount(doc: Doc) {
  return documentMap(doc)?.size ?? 0;
}

export function hasDatabaseDocumentAuthority(doc: Doc) {
  return databaseAuthorityCount(doc) > 0;
}

export function databaseAuthorityRecords(doc: Doc) {
  const records: {
    databaseId: string;
    rowId: string;
    columnId: string;
    writer: string;
  }[] = [];
  const map = documentMap(doc);
  if (!map) return records;
  for (const [key, writer] of map) {
    try {
      const value: unknown = JSON.parse(key);
      if (
        Array.isArray(value) &&
        value.length === 3 &&
        value.every(id => typeof id === 'string' && id) &&
        typeof writer === 'string' &&
        writer
      ) {
        records.push({
          databaseId: value[0],
          rowId: value[1],
          columnId: value[2],
          writer,
        });
      }
    } catch {
      // Noncanonical metadata is not a property identity.
    }
  }
  return records;
}

const exclusiveTypes = new Set(['number', 'date', 'progress', 'checkbox']);

export function supportsDatabaseAuthority(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string
) {
  return (
    model.store.getModelById(model.id) === model &&
    model.store.getModelById(rowId)?.parent?.id === model.id &&
    model.props.columns.some(
      column => column.id === columnId && exclusiveTypes.has(column.type)
    )
  );
}

/** Explicit source-side policy change: never overwrite the value itself.
 * Aliases must also revalidate their source/destination permission and identity.
 * The original source can release an orphaned lock. */
export function assignDatabaseAuthority(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  writer: string | null
) {
  if (model.store.readonly || model.store.getModelById(model.id) !== model)
    return false;
  if (
    writer !== null &&
    (!supportsDatabaseAuthority(model, rowId, columnId) ||
      !writerCurrent(model, writer))
  )
    return false;
  const key = databaseCellKey(model.id, rowId, columnId);
  const doc = model.store.spaceDoc;
  doc.transact(() => {
    if (writer === null) documentMap(doc)?.delete(key);
    else doc.getMap<string>(databaseAuthorityMapKey).set(key, writer);
  });
  return true;
}

export function databaseCellAuthority(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string
) {
  return authorityMap(model)?.get(databaseCellKey(model.id, rowId, columnId));
}

function writerCurrent(model: DatabaseBlockModel, writer: string) {
  try {
    const value: unknown = JSON.parse(writer);
    if (!Array.isArray(value) || value[2] !== 'native-view') return true;
    return (
      value[0] === model.store.id &&
      value[1] === model.id &&
      model.props.views.some(view => view.id === value[3])
    );
  } catch {
    return true;
  }
}

export function databaseCellWritable(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  writer = 'database'
) {
  const authority = databaseCellAuthority(model, rowId, columnId);
  return (
    writerCurrent(model, writer) &&
    (authority === undefined || authority === writer)
  );
}

export function hasDatabaseAuthority(
  model: DatabaseBlockModel,
  target: { rowId?: string; columnId?: string } = {}
) {
  const map: YMap<string> | undefined = authorityMap(model);
  if (!map) return false;
  for (const key of map.keys()) {
    try {
      const value: unknown = JSON.parse(key);
      if (
        Array.isArray(value) &&
        value[0] === model.id &&
        (target.rowId === undefined || value[1] === target.rowId) &&
        (target.columnId === undefined || value[2] === target.columnId)
      )
        return true;
    } catch {
      // Unknown or malformed keys are not a database identity.
    }
  }
  return false;
}
