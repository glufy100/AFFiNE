import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  assignDatabaseAuthority,
  type DatabaseBlockModel,
  databaseCellAuthority,
  databaseCellWritable,
  supportsDatabaseAuthority,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';

import { type Column, options, patchText } from './data';

/**
 * A captured edit describes one stable source database / row / property.
 * Its value is captured for comparison only; no destination stores it.
 * Call write after revalidating the view's document permissions.
 */
const editableTypes = new Set([
  'number',
  'progress',
  'checkbox',
  'date',
  'select',
  'multi-select',
  'link',
  'text',
  'rich-text',
]);

function snapshot(value: unknown): unknown {
  if (value instanceof Text) return value.toString();
  if (Array.isArray(value)) return [...value];
  return value;
}

function same(left: unknown, right: unknown) {
  if (Array.isArray(left) && Array.isArray(right))
    return left.length === right.length && left.every((v, i) => v === right[i]);
  return Object.is(left, right);
}

function valid(column: Column, value: unknown) {
  switch (column.type) {
    case 'number':
    case 'date':
      return (
        value === null || (typeof value === 'number' && Number.isFinite(value))
      );
    case 'progress':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 100
      );
    case 'checkbox':
      return typeof value === 'boolean';
    case 'select':
      return value === null || options(column).some(item => item.id === value);
    case 'multi-select':
      return (
        Array.isArray(value) &&
        value.every(id => options(column).some(o => o.id === id))
      );
    case 'link':
      return (
        typeof value === 'string' && (!value || /^https?:\/\//i.test(value))
      );
    case 'text':
      return typeof value === 'string';
    case 'rich-text':
      return typeof value === 'string' || value instanceof Text;
    default:
      return false;
  }
}

export function captureDatabaseProperty(
  db: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  canWrite: () => boolean,
  writer = 'database',
  data = new DatabaseBlockDataSource(db)
) {
  const row = db.store.getModelById(rowId);
  const originalColumn = db.props.columns.find(
    column => column.id === columnId
  );
  const raw = data.cellValueGet(rowId, columnId);
  const before = snapshot(raw);
  const currentColumn = () =>
    db.props.columns.find(
      c => c.id === columnId && c.type === originalColumn?.type
    );
  const writable = () =>
    !!row &&
    db.store.getModelById(db.id) === db &&
    db.store.getModelById(rowId) === row &&
    row.parent?.id === db.id &&
    !!originalColumn &&
    editableTypes.has(originalColumn.type) &&
    !!currentColumn() &&
    !db.store.readonly &&
    databaseCellWritable(db, rowId, columnId, writer) &&
    canWrite();
  return {
    value: before,
    writable,
    write(next: unknown): boolean {
      const column = currentColumn();
      if (
        !column ||
        !writable() ||
        !valid(column, next) ||
        !same(snapshot(data.cellValueGet(rowId, columnId)), before)
      )
        return false;
      if (column.type === 'rich-text') {
        const text = data.cellValueGet(rowId, columnId);
        const value = next instanceof Text ? next.toString() : String(next);
        if (text instanceof Text) {
          if (text !== raw) return false;
          db.store.captureSync();
          patchText(text, String(before ?? ''), value);
          db.store.captureSync();
          return text.toString() === value;
        }
        next = new Text(value);
      }
      if (same(snapshot(next), before)) return true;
      return data.cellValueChange(rowId, columnId, next, writer);
    },
  };
}

export function captureDatabaseTitle(
  db: DatabaseBlockModel,
  rowId: string,
  canWrite: () => boolean
) {
  const row = db.store.getModelById(rowId);
  const text = row?.text;
  const before = text?.toString() ?? '';
  const writable = () =>
    !!text &&
    db.store.getModelById(db.id) === db &&
    db.store.getModelById(rowId) === row &&
    row?.parent?.id === db.id &&
    row.text === text &&
    !db.store.readonly &&
    canWrite();
  return {
    value: before,
    writable,
    write(next: string) {
      if (!text || !writable() || text.toString() !== before) return false;
      db.store.captureSync();
      patchText(text, before, next);
      db.store.captureSync();
      return text.toString() === next;
    },
  };
}

/** Metadata compare-and-set, independent of cell value writes. Call only
 * after revalidating source and destination permissions. */
export function captureDatabaseAuthority(
  db: DatabaseBlockModel,
  rowId: string,
  columnId: string,
  writer: string,
  canWrite: () => boolean
) {
  if (!supportsDatabaseAuthority(db, rowId, columnId)) return;
  const before = databaseCellAuthority(db, rowId, columnId);
  const selected = before === writer;
  const writable = () =>
    canWrite() &&
    !db.store.readonly &&
    supportsDatabaseAuthority(db, rowId, columnId) &&
    databaseCellAuthority(db, rowId, columnId) === before;
  return {
    selected,
    writable,
    toggle: () =>
      writable() &&
      assignDatabaseAuthority(db, rowId, columnId, selected ? null : writer),
  };
}
