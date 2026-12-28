import type { Map as YMap } from 'yjs';

import type { DatabaseBlockModel } from './database-model.js';

/**
 * Canonical database-cell identity. The source document owns the lock;
 * a linked representation never persists the cell's value or policy.
 *
 * Keep authority metadata separate from the native cell value so replacing
 * a scalar doesn't silently erase the policy. Authority is not exposed to
 * users until all document-history and structural mutation paths enforce it.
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

function authorityMap(model: DatabaseBlockModel) {
  const doc = model.store.spaceDoc;
  if (!doc?.share.has(databaseAuthorityMapKey)) return;
  return doc.getMap<string>(databaseAuthorityMapKey);
}

export function databaseCellAuthority(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string
) {
  return authorityMap(model)?.get(databaseCellKey(model.id, rowId, columnId));
}

export function databaseCellWritable(
  model: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  writer = 'database'
) {
  const authority = databaseCellAuthority(model, rowId, columnId);
  return authority === undefined || authority === writer;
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
