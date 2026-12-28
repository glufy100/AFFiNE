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

// A duplicated document has its own sheet. Native surface primitives retain
// their IDs in a slice import; only keep bindings for shapes that actually
// survived the copy. External sources remain external and are permission
// checked when opened. Authority belongs to the original representations and
// must not accidentally lock an independent duplicate.
export function spreadsheetForDuplicate(
  data: ReturnType<typeof readSpreadsheet>,
  sourceDocId: string,
  targetDocId: string,
  hasShape: (id: string) => boolean
) {
  if (!data) return;
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith('authority:')) continue;
    if (!key.startsWith('shape-label:')) {
      result[key] = value;
      continue;
    }
    if (!hasShape(key.slice('shape-label:'.length))) continue;
    try {
      const binding: unknown = JSON.parse(value);
      if (
        !binding ||
        typeof binding !== 'object' ||
        !('sourceDocId' in binding)
      )
        continue;
      result[key] =
        binding.sourceDocId === sourceDocId
          ? JSON.stringify({ ...binding, sourceDocId: targetDocId })
          : value;
    } catch {
      // Do not copy invalid bindings into a fresh document.
    }
  }
  return result;
}
