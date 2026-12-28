import type { Doc } from 'yjs';

export const spreadsheetKey = 'affine:spreadsheet';
export const defaultViewKey = 'defaultView';

export function spreadsheetMap(doc: Doc) {
  return doc.getMap<string>(spreadsheetKey);
}

// Reading an ordinary note must not create spreadsheet state on its Y.Doc.
export function readSpreadsheet(doc: Doc) {
  if (!doc.share.has(spreadsheetKey)) return;
  const map = spreadsheetMap(doc);
  return map.size ? Object.fromEntries(map) : undefined;
}

// Older snapshots omit the sheet. That means "empty" on replacement, but
// an additive import must leave the target's existing cells alone.
export function restoreSpreadsheet(
  doc: Doc,
  data: Record<string, string> | undefined,
  replaceExisting: boolean
) {
  if (!data && !(replaceExisting && doc.share.has(spreadsheetKey))) return;
  const map = spreadsheetMap(doc);
  doc.transact(() => {
    if (replaceExisting) map.clear();
    for (const [key, value] of Object.entries(data ?? {})) map.set(key, value);
  });
}

// A duplicated document has its own sheet. Use the clone's precise ID map
// for surviving canvas primitives and same-document database projections.
// External sources stay external and are permission checked when opened.
// Authority belongs to the original representations, never the duplicate.
export function spreadsheetForDuplicate(
  data: ReturnType<typeof readSpreadsheet>,
  sourceDocId: string,
  targetDocId: string,
  copyElement: (
    id: string,
    kind: 'shape' | 'connector' | 'group'
  ) => boolean | string | undefined,
  blockIds: ReadonlyMap<string, string> = new Map()
) {
  if (!data) return;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith('authority:')) continue;
    const style =
      /^(connector|shape)-style:(.+):(strokeWidth|stroke|fillColor|strokeColor)$/.exec(
        key
      );
    if (
      (key.startsWith('connector-style:') || key.startsWith('shape-style:')) &&
      (!style ||
        (style[1] === 'connector'
          ? !['strokeWidth', 'stroke'].includes(style[3])
          : !['strokeWidth', 'fillColor', 'strokeColor'].includes(style[3])))
    )
      continue;
    const kind = style
      ? (style[1] as 'shape' | 'connector')
      : key.startsWith('shape-label:')
        ? 'shape'
        : key.startsWith('connector-label:')
          ? 'connector'
          : key.startsWith('group-label:')
            ? 'group'
            : key.startsWith('frame-label:')
              ? 'frame'
              : undefined;
    if (!kind) {
      if (key.startsWith('link:') || key.startsWith('chart:')) {
        try {
          const parsed: unknown = JSON.parse(value);
          if (parsed && typeof parsed === 'object') {
            if ('sourceDocId' in parsed && parsed.sourceDocId === sourceDocId) {
              const databaseId =
                'databaseId' in parsed && typeof parsed.databaseId === 'string'
                  ? blockIds.get(parsed.databaseId)
                  : undefined;
              result[key] = JSON.stringify({
                ...parsed,
                sourceDocId: targetDocId,
                ...(databaseId ? { databaseId } : {}),
                ...('rowIds' in parsed && Array.isArray(parsed.rowIds)
                  ? {
                      // A missing original row must never switch a pinned link to
                      // positional lookup, nor accidentally attach to a new row.
                      rowIds: parsed.rowIds.map(id =>
                        typeof id === 'string'
                          ? (blockIds.get(id) ?? 'missing-clone-row:' + id)
                          : id
                      ),
                    }
                  : {}),
              });
              continue;
            }
            if (
              'kind' in parsed &&
              parsed.kind === 'range' &&
              'options' in parsed &&
              parsed.options &&
              typeof parsed.options === 'object' &&
              'sourceDocId' in parsed.options &&
              parsed.options.sourceDocId === sourceDocId
            ) {
              result[key] = JSON.stringify({
                ...parsed,
                options: { ...parsed.options, sourceDocId: targetDocId },
              });
              continue;
            }
          }
        } catch {
          // Keep legacy unrelated metadata intact.
        }
      }
      result[key] = value;
      continue;
    }
    const original = style ? style[2] : key.slice((kind + '-label:').length);
    const copied =
      kind === 'frame' ? blockIds.get(original) : copyElement(original, kind);
    if (!copied) continue;
    const copiedId = typeof copied === 'string' ? copied : original;
    const newKey = style
      ? style[1] + '-style:' + copiedId + ':' + style[3]
      : kind + '-label:' + copiedId;
    try {
      const binding: unknown = JSON.parse(value);
      if (
        !binding ||
        typeof binding !== 'object' ||
        !('sourceDocId' in binding)
      )
        continue;
      result[newKey] =
        binding.sourceDocId === sourceDocId
          ? JSON.stringify({ ...binding, sourceDocId: targetDocId })
          : value;
    } catch {
      // Do not copy invalid bindings into a fresh document.
    }
  }
  return result;
}
