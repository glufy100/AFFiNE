import {
  currentTodoWriter,
  todoAuthorityRecords,
} from '@blocksuite/affine-model';
import {
  type ExtensionType,
  type Store,
  type StoreMutation,
  StoreMutationPolicyIdentifier,
} from '@blocksuite/store';

const reason =
  'Release the task source of truth before modifying its protected data.';

function check(store: Store, mutation: StoreMutation): string | undefined {
  const locks = new Map(todoAuthorityRecords(store.spaceDoc));
  if (!locks.size) return;
  if (mutation.kind === 'history' || mutation.kind === 'restore') return reason;
  const children = (id: string) =>
    store.doc.yBlocks.get(id)?.get('sys:children').toArray() ?? [];
  const protects = (id: string) => {
    const stack = [id];
    const seen = new Set<string>();
    while (stack.length) {
      const next = stack.pop()!;
      if (locks.has(next)) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push(...children(next));
    }
    return false;
  };
  switch (mutation.kind) {
    case 'canvas-delete':
      return undefined;
    case 'delete':
      return protects(mutation.blockId) ? reason : undefined;
    case 'move':
      return mutation.blocks.some(
        id => protects(id) && store.getParent(id)?.id !== mutation.parentId
      )
        ? reason
        : undefined;
    case 'add':
      return mutation.children.some(protects) ? reason : undefined;
    case 'update': {
      if (!mutation.properties) return reason;
      const locked = locks.get(mutation.blockId);
      if (
        locked !== undefined &&
        (mutation.properties.includes('type') ||
          (mutation.properties.includes('checked') &&
            currentTodoWriter(store, mutation.blockId) !== locked))
      )
        return reason;
      if (mutation.children) {
        const previous = new Set(children(mutation.blockId));
        const next = new Set(mutation.children);
        const changed = [...previous]
          .filter(id => !next.has(id))
          .concat([...next].filter(id => !previous.has(id)));
        if (changed.some(protects)) return reason;
      }
      return undefined;
    }
  }
}
export const TodoAuthorityPolicyExtension: ExtensionType = {
  setup(di) {
    di.addImpl(StoreMutationPolicyIdentifier('todo-authority'), () => ({
      check,
    }));
  },
};
