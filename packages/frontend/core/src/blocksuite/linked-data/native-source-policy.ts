import {
  hasNativeSourceDocumentAuthority,
  nativeSourceAuthorityMapKey,
  nativeSourceRecords,
} from '@blocksuite/affine/model';
import {
  type ExtensionType,
  type Store,
  type StoreMutation,
  StoreMutationPolicyIdentifier,
} from '@blocksuite/affine/store';
const reason =
  'Release the native source-of-truth selection before modifying its protected structure.';
function check(store: Store, mutation: StoreMutation): string | undefined {
  const doc = store.spaceDoc;
  if (!hasNativeSourceDocumentAuthority(doc)) return;
  if (mutation.kind === 'history' || mutation.kind === 'restore') return reason;
  const records = nativeSourceRecords(doc);
  if (records.length !== doc.getMap(nativeSourceAuthorityMapKey).size)
    return reason;
  const ids = new Set(records.map(record => record.blockId));
  const cells = new Set(
    records
      .filter(record => record.field.kind === 'cell')
      .map(record => record.blockId)
  );
  const children = (id: string) =>
    store.doc.yBlocks.get(id)?.get('sys:children').toArray() ?? [];
  const protects = (id: string) => {
    const stack = [id];
    const seen = new Set<string>();
    while (stack.length) {
      const next = stack.pop();
      if (next === undefined) continue;
      if (ids.has(next)) return true;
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
      if (
        cells.has(mutation.blockId) &&
        mutation.properties.some(
          key => key === 'rows' || key === 'columns' || key === 'cells'
        )
      )
        return reason;
      if (mutation.children) {
        const old = new Set(children(mutation.blockId));
        const next = new Set(mutation.children);
        if (
          [...old]
            .filter(id => !next.has(id))
            .concat([...next].filter(id => !old.has(id)))
            .some(protects)
        )
          return reason;
      }
      return undefined;
    }
  }
}
export const NativeSourceAuthorityPolicyExtension: ExtensionType = {
  setup(di) {
    di.addImpl(
      StoreMutationPolicyIdentifier('native-source-authority'),
      () => ({ check })
    );
  },
};
