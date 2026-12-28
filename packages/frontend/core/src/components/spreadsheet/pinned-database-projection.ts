import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import type { LinkSpec } from './live-values';

export const maxPinnedDatabaseRows = 500;
export const pinnedDatabaseScalarTypes = new Set([
  'number',
  'date',
  'progress',
  'checkbox',
]);

export type PinnedDatabaseSpec = LinkSpec & {
  databaseId: string;
  rowIds: string[];
  columns: string[];
};

/** A pinned relation is explicitly distinct from a positional projection.
 * Invalid metadata must never fall back to positional row ordering. */
export function isPinnedDatabaseSpec(
  link: LinkSpec
): link is PinnedDatabaseSpec {
  return (
    typeof link.databaseId === 'string' &&
    !!link.databaseId &&
    !link.sourceRange &&
    Array.isArray(link.rowIds) &&
    link.rowIds.length > 0 &&
    link.rowIds.length <= maxPinnedDatabaseRows &&
    link.rowIds.every(id => typeof id === 'string' && !!id) &&
    new Set(link.rowIds).size === link.rowIds.length &&
    Array.isArray(link.columns) &&
    link.columns.length > 0 &&
    link.columns.length <= 256 &&
    link.columns.every(id => typeof id === 'string' && !!id) &&
    new Set(link.columns).size === link.columns.length &&
    (link.header === undefined || typeof link.header === 'boolean')
  );
}

const refError = '#REF!';
type ProjectedValue = { value: string; missing?: true };
const missing: ProjectedValue = { value: refError, missing: true };

function scalar(type: string, raw: unknown): ProjectedValue {
  if (raw === null || raw === undefined) return { value: '' };
  if (type === 'checkbox') {
    return typeof raw === 'boolean'
      ? { value: raw ? 'TRUE' : 'FALSE' }
      : missing;
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return missing;
  if (type === 'number' || type === 'progress') {
    return { value: String(raw) };
  }
  if (type === 'date') {
    const date = new Date(raw);
    if (!Number.isFinite(date.getTime())) return missing;
    return {
      value: [
        String(date.getFullYear()).padStart(4, '0'),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-'),
    };
  }
  return missing;
}

/** Build an ephemeral typed projection using only the authorized source.
 * Stable row and column IDs are selected in the caller's explicit order.
 * No cell value or source model is written into destination metadata. */
export function pinnedDatabaseProjection(
  source: Store | undefined,
  link: LinkSpec,
  width: number,
  height: number
) {
  if (
    !source ||
    source.id !== link.sourceDocId ||
    !isPinnedDatabaseSpec(link) ||
    link.columns.length !== width ||
    link.rowIds.length + (link.header === false ? 0 : 1) !== height
  )
    return { broken: true, read: () => missing };
  const model = source.getModelById(link.databaseId);
  if (model?.flavour !== 'affine:database')
    return { broken: true, read: () => missing };
  const db = model as DatabaseBlockModel;
  const rows = new Set(db.children.map(row => row.id));
  const columns = new Map(
    db.props.columns
      .filter(column => pinnedDatabaseScalarTypes.has(column.type))
      .map(column => [column.id, column])
  );
  const header = link.header !== false;
  const broken =
    link.rowIds.some(rowId => !rows.has(rowId)) ||
    link.columns.some(columnId => !columns.has(columnId));
  return {
    broken,
    read(rowIndex: number, columnIndex: number): ProjectedValue {
      const columnId = link.columns[columnIndex];
      const column = columns.get(columnId);
      if (!column) return missing;
      if (header && rowIndex === 0) return { value: column.name };
      const rowId = link.rowIds[rowIndex - (header ? 1 : 0)];
      if (!rowId || !rows.has(rowId)) return missing;
      return scalar(column.type, db.props.cells[rowId]?.[columnId]?.value);
    },
  };
}
