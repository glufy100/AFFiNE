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
