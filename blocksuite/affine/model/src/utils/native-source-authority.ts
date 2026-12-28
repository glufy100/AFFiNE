import type { BlockModel } from '@blocksuite/store';
import type { Doc, Text as YText } from 'yjs';

import type { TableBlockModel } from '../blocks/table';

// The native object remains editable; this flag restricts projections only.
export const nativeSourceAuthorityMapKey = 'nativeSourceAuthority:v1';
export type NativeSourceField =
  | { kind: 'text' }
  | { kind: 'cell'; rowId: string; columnId: string };
export function nativeSourceKey(blockId: string, field: NativeSourceField) {
  return JSON.stringify(
    field.kind === 'text'
      ? [blockId, 'text']
      : [blockId, 'cell', field.rowId, field.columnId]
  );
}
function map(doc: Doc) {
  return doc.share.has(nativeSourceAuthorityMapKey)
    ? doc.getMap<boolean>(nativeSourceAuthorityMapKey)
    : undefined;
}
export function hasNativeSourceDocumentAuthority(doc: Doc) {
  return !!map(doc)?.size;
}
export function nativeSourceRecords(doc: Doc) {
  const records: { blockId: string; field: NativeSourceField }[] = [];
  for (const key of map(doc)?.keys() ?? []) {
    try {
      const value: unknown = JSON.parse(key);
      if (
        !Array.isArray(value) ||
        !value.every(id => typeof id === 'string' && id)
      )
        continue;
      if (value.length === 2 && value[1] === 'text')
        records.push({ blockId: value[0], field: { kind: 'text' } });
      else if (value.length === 4 && value[1] === 'cell')
        records.push({
          blockId: value[0],
          field: { kind: 'cell', rowId: value[2], columnId: value[3] },
        });
    } catch {
      /* malformed authority cannot identify an editable source */
    }
  }
  return records;
}
export function nativeSourceText(
  model: BlockModel,
  field: NativeSourceField
): YText | undefined {
  if (field.kind === 'text') {
    if (
      !['affine:paragraph', 'affine:list', 'affine:code'].includes(
        model.flavour
      )
    )
      return;
    return model.text?.yText;
  }
  if (model.flavour !== 'affine:table') return;
  const table = model as TableBlockModel;
  if (!table.props.rows[field.rowId] || !table.props.columns[field.columnId])
    return;
  return table.props.cells[`${field.rowId}:${field.columnId}`]?.text.yText;
}
export function nativeSourceLocked(
  model: BlockModel,
  field: NativeSourceField
) {
  return (
    map(model.store.spaceDoc)?.has(nativeSourceKey(model.id, field)) ?? false
  );
}
export function hasNativeSourceCellLock(
  table: TableBlockModel,
  axis: { rowId?: string; columnId?: string }
) {
  return nativeSourceRecords(table.store.spaceDoc).some(
    record =>
      record.blockId === table.id &&
      record.field.kind === 'cell' &&
      (axis.rowId === undefined || axis.rowId === record.field.rowId) &&
      (axis.columnId === undefined || axis.columnId === record.field.columnId)
  );
}
export function assignNativeSourceLock(
  model: BlockModel,
  field: NativeSourceField,
  expectedText: YText | undefined,
  expected: boolean,
  next: boolean
) {
  if (
    model.store.readonly ||
    model.store.getModelById(model.id) !== model ||
    !expectedText ||
    nativeSourceText(model, field) !== expectedText ||
    nativeSourceLocked(model, field) !== expected
  )
    return false;
  const doc = model.store.spaceDoc;
  const key = nativeSourceKey(model.id, field);
  doc.transact(() => {
    if (next) doc.getMap<boolean>(nativeSourceAuthorityMapKey).set(key, true);
    else map(doc)?.delete(key);
  });
  return true;
}
