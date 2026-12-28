import {
  databaseAuthorityCount,
  databaseAuthorityRecords,
  hasDatabaseDocumentAuthority,
} from '@blocksuite/affine-model';
import {
  type ExtensionType,
  type Store,
  type StoreMutation,
  StoreMutationPolicyIdentifier,
} from '@blocksuite/store';

const reason =
  'Release the database source-of-truth fields before modifying their protected data.';

/**
 * Check the canonical Y.Doc block tree, not a query-filtered editor view.
 * Locked rows and their ancestors cannot be deleted or reparented by
 * generic block CRUD. Scalar writes use the separate typed cell policy.
 */
function check(store: Store, mutation: StoreMutation): string | undefined {
  const doc = store.spaceDoc;
  if (!hasDatabaseDocumentAuthority(doc)) return;
  if (mutation.kind === 'history' || mutation.kind === 'restore') return reason;

  const locks = databaseAuthorityRecords(doc);
  // A malformed record can't be attributed to a block. Fail closed on
  // structural operations until the source's authority data is recovered.
  if (locks.length !== databaseAuthorityCount(doc)) return reason;
  const protectedIds = new Set(
    locks.flatMap(lock => [lock.databaseId, lock.rowId])
  );
  const protectedDatabases = new Set(locks.map(lock => lock.databaseId));
  const yBlocks = store.doc.yBlocks;
  const children = (id: string) =>
    yBlocks.get(id)?.get('sys:children').toArray() ?? [];

  const protects = (blockId: string) => {
    const stack = [blockId];
    const visited = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (protectedIds.has(id)) return true;
      if (visited.has(id)) continue;
      visited.add(id);
      stack.push(...children(id));
    }
    return false;
  };

  switch (mutation.kind) {
    case 'canvas-delete':
      // Actual database block deletions still run their own tree preflight.
      return undefined;
    case 'delete':
      return protects(mutation.blockId) ? reason : undefined;
    case 'move':
      // Same-parent reordering preserves the stable database/row identities.
      return mutation.blocks.some(
        id => protects(id) && store.getParent(id)?.id !== mutation.parentId
      )
        ? reason
        : undefined;
    case 'add':
      return mutation.children.some(protects) ? reason : undefined;
    case 'update': {
      // An arbitrary callback cannot be inspected without running it.
      if (!mutation.properties) return reason;
      if (
        protectedDatabases.has(mutation.blockId) &&
        mutation.properties.some(key => key === 'cells' || key === 'columns')
      )
        return reason;
      if (mutation.children) {
        const old = new Set(children(mutation.blockId));
        const next = new Set(mutation.children);
        const changed = [...old]
          .filter(id => !next.has(id))
          .concat([...next].filter(id => !old.has(id)));
        if (changed.some(protects)) return reason;
      }
      return undefined;
    }
  }
}

export const DatabaseAuthorityPolicyExtension: ExtensionType = {
  setup(di) {
    di.addImpl(StoreMutationPolicyIdentifier('database-authority'), () => ({
      check,
    }));
  },
};
