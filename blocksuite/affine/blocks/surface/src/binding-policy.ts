import {
  hasBoundFrameTitle,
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
  // Frame titles belong to real blocks, not surface primitives. Their
  // local projection may not become detached by generic block CRUD.
  const children = (id: string): string[] =>
    store.doc.yBlocks.get(id)?.get('sys:children')?.toArray() ?? [];
  const protects = (blockId: string) => {
    const stack = [blockId];
    const visited = new Set<string>();
    while (stack.length) {
      const id = stack.pop();
      if (!id || visited.has(id)) continue;
      visited.add(id);
      if (hasBoundFrameTitle(store.spaceDoc, id)) return true;
      if (store.doc.yBlocks.get(id)?.get('sys:flavour') === 'affine:surface')
        return true;
      stack.push(...children(id));
    }
    return false;
  };
  if (mutation.kind === 'delete')
    return protects(mutation.blockId) ? reason : undefined;
  if (mutation.kind === 'update') {
    // A callback may change arbitrary children or props; do not execute
    // it against an ancestor containing a bound frame.
    if (
      !mutation.properties &&
      keys.some(key => key.startsWith('frame-label:')) &&
      protects(mutation.blockId)
    )
      return reason;
    if (
      hasBoundFrameTitle(store.spaceDoc, mutation.blockId) &&
      (!mutation.properties || mutation.properties.includes('title'))
    )
      return reason;
    if (mutation.children) {
      const next = new Set(mutation.children);
      if (children(mutation.blockId).some(id => !next.has(id) && protects(id)))
        return reason;
    }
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
