import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { parseCanvasStyleValue } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { setSheetCell } from '../../components/spreadsheet/cell-checkbox';
import { canonicalCellWritable } from '../../components/spreadsheet/live-values';
import { coordinates, type SheetMap } from '../../components/spreadsheet/model';
import {
  contains,
  region,
  writePolicy,
} from '../../components/spreadsheet/sheet-layout';
import { collectGroupBindings } from './live-bindings';
import { captureGroupBindingMember, groupBindingMembers } from './projection';

/** Caller holds definition read permission. Resolve only one named member
 * binding from the supported group; never trust a supplied cell or doc ID. */
export function groupCellReference(
  definition: Store,
  groupId: string,
  bindingKey: string
) {
  const members = groupBindingMembers(definition, groupId);
  if (!members) return;
  return collectGroupBindings(definition, members).refs.find(
    ref => ref.key === bindingKey
  );
}

function literalCell(map: SheetMap, cell: string) {
  const position = coordinates(cell);
  if (
    !position ||
    map.size > 50000 ||
    map.has('authority:' + cell) ||
    map.has('locked:' + cell) ||
    map.has('checkbox:' + cell)
  )
    return;
  let ranges = 0;
  for (const [key, value] of map) {
    if (!key.startsWith('link:') && !key.startsWith('merge:')) continue;
    if (++ranges > 256) return;
    const rawRange = key.startsWith('link:') ? key.slice(5) : value;
    const target = typeof rawRange === 'string' ? region(rawRange) : undefined;
    // Reject even a corrupted link or merge; the underlying value is not
    // necessarily its displayed or canonical cell.
    if (!target || contains(target, position)) return;
  }
  const raw = map.get(cell);
  if (
    raw !== undefined &&
    (typeof raw !== 'string' ||
      raw.length > 512 ||
      raw.trimStart().startsWith('='))
  )
    return;
  return { raw };
}

/** Capture a shared literal cell only. The caller supplies a current view /
 * permission check and must refresh read+write permissions on destination,
 * definition and sheet before invoking write. Never changes authority or
 * edits the group definition, destination, another linked range or formula. */
export function captureGroupCell(
  definition: Store,
  groupId: string,
  bindingKey: string,
  sheet: Store,
  stillCurrent: () => boolean,
  writer: string
) {
  const ref = groupCellReference(definition, groupId, bindingKey);
  if (
    !ref ||
    ref.sourceDocId !== sheet.id ||
    sheet.readonly ||
    sheet.workspace.id !== definition.workspace.id ||
    !sheet.spaceDoc.share.has(spreadsheetKey) ||
    !stillCurrent()
  )
    return;
  const member = captureGroupBindingMember(definition, groupId, ref.member);
  if (!member) return;
  const spaceDoc = sheet.spaceDoc;
  const map = spreadsheetMap(spaceDoc);
  const initial = literalCell(map, ref.cell);
  if (!initial) return;
  const current = () => {
    if (
      !stillCurrent() ||
      sheet.readonly ||
      sheet.spaceDoc !== spaceDoc ||
      !spaceDoc.share.has(spreadsheetKey) ||
      spreadsheetMap(spaceDoc) !== map ||
      !member()
    )
      return false;
    const nextRef = groupCellReference(definition, groupId, bindingKey);
    const next = literalCell(map, ref.cell);
    return (
      !!nextRef &&
      nextRef.raw === ref.raw &&
      nextRef.member.id === ref.member.id &&
      nextRef.member.kind === ref.member.kind &&
      nextRef.sourceDocId === sheet.id &&
      nextRef.cell === ref.cell &&
      !!next &&
      Object.is(next.raw, initial.raw) &&
      canonicalCellWritable(map, ref.cell, writer)
    );
  };
  if (!current()) return;
  return {
    sourceDocId: ref.sourceDocId,
    cell: ref.cell,
    expected: initial.raw ?? '',
    current,
    write(next: string, transact?: (edit: () => void) => void) {
      if (
        typeof next !== 'string' ||
        next.length > 512 ||
        next.trimStart().startsWith('=') ||
        (ref.field !== 'label' &&
          parseCanvasStyleValue(ref.field, next) === undefined) ||
        !current() ||
        !writePolicy(map, writer)(ref.cell, next)
      )
        return false;
      if ((initial.raw ?? '') === next) return true;
      let written = false;
      const edit = () => {
        if (!current() || !writePolicy(map, writer)(ref.cell, next)) return;
        setSheetCell(map, ref.cell, next, writer);
        written = (map.get(ref.cell) ?? '') === next;
      };
      if (transact) transact(edit);
      else spaceDoc.transact(edit);
      return written;
    },
  };
}
