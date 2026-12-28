import {
  rawCanvasBindingElementId,
  rawCanvasBindingKeys,
} from '@blocksuite/affine-model';
import {
  type ExtensionType,
  type Store,
  type StoreMutation,
  StoreMutationPolicyIdentifier,
} from '@blocksuite/store';

const reason =
  'Release source-of-truth ownership and unlink canvas values before deleting their representation.';

function check(store: Store, mutation: StoreMutation): string | undefined {
  const keys = rawCanvasBindingKeys(store.spaceDoc);
  if (!keys.length) return;
  // History created before a link may remove the representation without
  // touching the separately stored reference or canonical authority.
  if (mutation.kind === 'history' || mutation.kind === 'restore') return reason;
  if (mutation.kind === 'canvas-delete') {
    const ids = new Set(mutation.elementIds);
    return keys.some(key => {
      const id = rawCanvasBindingElementId(key);
      return !id || ids.has(id);
    })
      ? reason
      : undefined;
  }
  if (mutation.kind !== 'delete') return;
  // Removing an ancestor of the surface bypasses primitive CRUD.
  const stack = [mutation.blockId];
  const visited = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const block = store.doc.yBlocks.get(id);
    if (block?.get('sys:flavour') === 'affine:surface') return reason;
    stack.push(...(block?.get('sys:children')?.toArray() ?? []));
  }
  return undefined;
}

export const CanvasBindingPolicyExtension: ExtensionType = {
  setup(di) {
    di.addImpl(StoreMutationPolicyIdentifier('canvas-binding'), () => ({
      check,
    }));
  },
};
