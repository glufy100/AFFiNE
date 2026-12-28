import {
  assignNativeSourceLock,
  assignNativeSourceWriter,
  assignTodoAuthority,
  type ListBlockModel,
  type NativeSourceField,
  nativeSourceLocked,
  nativeSourceWriter,
  nativeTodoWriter,
  plainParagraphAliasEligible,
  type TableBlockModel,
  todoCheckedAuthority,
  todoCheckedWritable,
  withNativeSourceWriter,
  writeTodoChecked,
} from '@blocksuite/affine/model';
import { type BlockModel, Text } from '@blocksuite/affine/store';

import { patchText } from './data';

// This identity belongs to the open native object, not its title or position.
// A replacement with the same visible value must invalidate pending editors.
const identities = new WeakMap<object, number>();
let nextIdentity = 0;
function identity(object: object | undefined) {
  if (!object) return 0;
  let id = identities.get(object);
  if (id === undefined) {
    id = ++nextIdentity;
    identities.set(object, id);
  }
  return id;
}

type CanWrite = () => boolean;
function currentBlock(block: BlockModel, canWrite: CanWrite) {
  return (
    !block.store.readonly &&
    block.store.getModelById(block.id) === block &&
    canWrite()
  );
}

type TextEdit = {
  identity: string;
  value: string;
  writable: () => boolean;
  locked: boolean;
  lockEditable: () => boolean;
  toggleNativeLock: () => boolean;
  aliasEligible: boolean;
  aliasSelected: boolean;
  aliasOwned: boolean;
  toggleAliasLock: () => boolean;
  read: () => string | undefined;
  write: (expected: string, next: string) => boolean;
};

function captureText(
  block: BlockModel,
  field: NativeSourceField,
  getText: () => Text | undefined,
  canWrite: CanWrite,
  create?: (next: Text) => void,
  writer?: string
): TextEdit {
  const raw = getText();
  const yText = raw?.yText;
  const value = raw?.toString() ?? '';
  const current = () => getText()?.yText === yText;
  const editable = () => currentBlock(block, canWrite) && current();
  const locked = nativeSourceLocked(block, field);
  const owner = nativeSourceWriter(block, field);
  const aliasSelected = !!writer && owner === writer;
  const aliasEligible =
    !!writer && field.kind === 'text' && plainParagraphAliasEligible(block);
  const lockEditable = () =>
    editable() &&
    !!yText &&
    typeof nativeSourceWriter(block, field) !== 'string';
  const writable = () =>
    editable() &&
    (nativeSourceWriter(block, field) === undefined ||
      (!!writer &&
        nativeSourceWriter(block, field) === writer &&
        plainParagraphAliasEligible(block))) &&
    (!!raw || !!create) &&
    (!raw || raw.length === raw.toString().length);
  return {
    identity: JSON.stringify([identity(block), field, identity(yText)]),
    locked,
    aliasEligible,
    aliasSelected,
    aliasOwned: typeof owner === 'string',
    toggleAliasLock: () =>
      !!writer &&
      aliasEligible &&
      editable() &&
      (owner === undefined || owner === writer) &&
      assignNativeSourceWriter(
        block,
        field,
        yText,
        owner,
        aliasSelected ? undefined : writer
      ),
    lockEditable,
    toggleNativeLock: () =>
      lockEditable() &&
      assignNativeSourceLock(block, field, yText, locked, !locked),
    value,
    writable,
    read: () => (writable() ? (getText()?.toString() ?? '') : undefined),
    write(expected, next) {
      if (!writable() || (getText()?.toString() ?? '') !== expected)
        return false;
      if (expected === next) return true;
      block.store.captureSync();
      try {
        if (raw)
          withNativeSourceWriter(raw.yText, writer, () =>
            patchText(raw, expected, next)
          );
        else create?.(new Text(next));
        return getText()?.toString() === next;
      } finally {
        block.store.captureSync();
      }
    },
  };
}

export function captureSyncText(
  block: BlockModel,
  canWrite: CanWrite,
  writer?: string
): TextEdit {
  return captureText(
    block,
    { kind: 'text' },
    () => block.text,
    canWrite,
    undefined,
    writer
  );
}

export function captureSyncCell(
  table: TableBlockModel,
  rowId: string,
  columnId: string,
  canWrite: CanWrite
): TextEdit {
  const key = `${rowId}:${columnId}`;
  return captureText(
    table,
    { kind: 'cell', rowId, columnId },
    () => table.props.cells[key]?.text,
    () =>
      !!table.props.rows[rowId] &&
      !!table.props.columns[columnId] &&
      canWrite(),
    text => {
      table.props.cells[key] = { text };
    }
  );
}

export function captureTodoChecked(
  list: ListBlockModel,
  canWrite: CanWrite,
  writer = nativeTodoWriter
) {
  const value = list.props.checked;
  const authority = todoCheckedAuthority(list);
  const editable = () =>
    currentBlock(list, canWrite) && list.props.type === 'todo';
  const writable = () => editable() && todoCheckedWritable(list, writer);
  return {
    identity: JSON.stringify([identity(list), 'checked', writer]),
    value,
    authority,
    selected: authority === writer,
    editable,
    writable,
    read: () => (editable() ? list.props.checked : undefined),
    write(next: boolean) {
      return writable() && writeTodoChecked(list, value, next, writer);
    },
    toggleAuthority() {
      return (
        editable() &&
        assignTodoAuthority(
          list,
          authority,
          authority === writer ? null : writer
        )
      );
    },
  };
}
