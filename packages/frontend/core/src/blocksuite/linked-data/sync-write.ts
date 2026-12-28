import type { ListBlockModel, TableBlockModel } from '@blocksuite/affine/model';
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
  read: () => string | undefined;
  write: (expected: string, next: string) => boolean;
};

function captureText(
  block: BlockModel,
  address: readonly string[],
  getText: () => Text | undefined,
  canWrite: CanWrite,
  create?: (next: Text) => void
): TextEdit {
  const raw = getText();
  const yText = raw?.yText;
  const value = raw?.toString() ?? '';
  const current = () => getText()?.yText === yText;
  const writable = () =>
    currentBlock(block, canWrite) &&
    current() &&
    (!!raw || !!create) &&
    (!raw || raw.length === raw.toString().length);
  return {
    identity: JSON.stringify([identity(block), ...address, identity(yText)]),
    value,
    writable,
    read: () => (writable() ? (getText()?.toString() ?? '') : undefined),
    write(expected, next) {
      if (!writable() || (getText()?.toString() ?? '') !== expected)
        return false;
      if (expected === next) return true;
      block.store.captureSync();
      try {
        if (raw) patchText(raw, expected, next);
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
  canWrite: CanWrite
): TextEdit {
  return captureText(block, ['text'], () => block.text, canWrite);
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
    ['cell', rowId, columnId],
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

export function captureTodoChecked(list: ListBlockModel, canWrite: CanWrite) {
  const value = list.props.checked;
  const writable = () =>
    currentBlock(list, canWrite) && list.props.type === 'todo';
  return {
    identity: JSON.stringify([identity(list), 'checked']),
    value,
    writable,
    read: () => (writable() ? list.props.checked : undefined),
    write(next: boolean) {
      if (!writable() || list.props.checked !== value) return false;
      if (next === value) return true;
      list.store.captureSync();
      try {
        list.store.updateBlock(list, { checked: next });
        return list.props.checked === next;
      } finally {
        list.store.captureSync();
      }
    },
  };
}
