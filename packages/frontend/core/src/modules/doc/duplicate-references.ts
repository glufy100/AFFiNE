import type { BlockSnapshot, SliceSnapshot } from '@blocksuite/affine/store';

type BoundKind = 'shape' | 'connector' | 'group';
type Primitive = {
  surface: BlockSnapshot;
  surfaceId: string;
  value: object;
  kind: BoundKind;
};
function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function prepareDuplicateReferences(
  snapshot: SliceSnapshot,
  targetDocId: string,
  generateId: () => string,
  preparedIds: Map<string, string>
) {
  const blocks: BlockSnapshot[] = [];
  const primitives = new Map<string, Primitive>();
  const groups = new Set<string>();
  const collect = (block: BlockSnapshot) => {
    if (preparedIds.has(block.id))
      throw new Error('Duplicate snapshot block ID');
    preparedIds.set(block.id, generateId());
    blocks.push(block);
    if (block.flavour === 'affine:surface') {
      for (const [id, raw] of Object.entries(
        record(block.props.elements) ?? {}
      )) {
        const element = record(raw);
        if (element?.type === 'group') groups.add(id);
        if (
          !element ||
          (element.type !== 'shape' &&
            element.type !== 'connector' &&
            element.type !== 'group')
        )
          continue;
        primitives.set(id, {
          surface: block,
          surfaceId: block.id,
          value: element,
          kind: element.type,
        });
      }
    }
    block.children.forEach(collect);
  };
  snapshot.content.forEach(collect);
  for (const block of blocks) {
    if (block.flavour === 'affine:linked-data') {
      const source = record(block.props.source);
      if (
        source?.docId !== snapshot.pageId ||
        source.workspaceId !== snapshot.workspaceId
      )
        continue;
      // A dangling source in the original must never become a writable
      // reference back to the original on the copy.
      const id =
        typeof source.blockId === 'string' && preparedIds.get(source.blockId);
      block.props.source =
        source.sheet === true
          ? { ...source, docId: targetDocId, blockId: '' }
          : id
            ? { ...source, docId: targetDocId, blockId: id }
            : null;
    } else if (block.flavour === 'affine:component-instance') {
      const source = record(block.props.source);
      if (
        source?.docId === snapshot.pageId &&
        source.workspaceId === snapshot.workspaceId
      )
        block.props.source =
          typeof source.groupId === 'string' && groups.has(source.groupId)
            ? { ...source, docId: targetDocId }
            : null;
    } else if (block.flavour === 'affine:chart') {
      const chart = record(block.props.linkedChart);
      if (chart?.sourceDocId === snapshot.pageId)
        block.props.linkedChart = { ...chart, sourceDocId: targetDocId };
    } else if (block.flavour === 'affine:action-button') {
      const config = record(block.props.config);
      if (!Array.isArray(config?.actions)) continue;
      block.props.config = {
        ...config,
        actions: config.actions.map((raw: unknown) => {
          const action = record(raw);
          if (
            !action ||
            (action.kind !== 'rowAction' && action.kind !== 'statusAction')
          )
            return raw;
          const database =
            typeof action.database === 'string' &&
            preparedIds.get(action.database);
          const row =
            typeof action.row === 'string' && preparedIds.get(action.row);
          return {
            ...action,
            ...(database ? { database } : {}),
            ...(row ? { row } : {}),
          };
        }),
      };
    }
  }

  return {
    blockIds: preparedIds,
    // Use the specific *imported* surface, never a root's first surface while
    // the old default surface is still being deleted in a Yjs transaction.
    // Snapshot transformers may rename primitive keys in place; capture the
    // primitive object identity as well as its original key.
    element(id: string, kind: BoundKind) {
      const original = primitives.get(id);
      if (!original || original.kind !== kind) return;
      const current = Object.entries(
        record(original.surface.props.elements) ?? {}
      );
      const match =
        current.find(([, value]) => value === original.value) ??
        current.find(
          ([key, value]) => key === id && record(value)?.type === kind
        );
      const surfaceId = preparedIds.get(original.surfaceId);
      if (!match || !surfaceId) return;
      return { id: match[0], surfaceId };
    },
  };
}

// A dependency ID is a comma-, semicolon- or newline-delimited token.
// Preserve whitespace and unrelated IDs; only rewrite exact fallback row IDs.
export function remapDependencyTokens(
  value: string,
  mappings: ReadonlyMap<string, string>[]
) {
  return value
    .split(/([,;\n])/)
    .map((token, index) => {
      if (index % 2 || !token.trim()) return token;
      const old = token.trim();
      const mapped = mappings.map(map => map.get(old) ?? old);
      const next = mapped[0];
      if (!next || next === old || mapped.some(id => id !== next)) return token;
      const offset = token.indexOf(old);
      return token.slice(0, offset) + next + token.slice(offset + old.length);
    })
    .join('');
}
