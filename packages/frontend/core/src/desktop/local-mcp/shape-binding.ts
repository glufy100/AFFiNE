import {
  cellAuthority,
  shapeLabelBindings,
} from '@affine/core/components/spreadsheet/live-values';
import { coordinates } from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { ShapeElementModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertVisible,
  McpError,
  previewOnly,
  withPage,
} from './access';
import { revisionOf } from './revision';

function existingMap(store: Store) {
  return store.spaceDoc.share.has(spreadsheetKey)
    ? spreadsheetMap(store.spaceDoc)
    : undefined;
}

export async function bindCanvasLabel(
  access: Access,
  args: Args<'bind_canvas_label'>
) {
  const link = args.action === 'link';
  const newSourceId = args.sourceDocId;
  const cell = args.cell?.toUpperCase();
  if (link && (!newSourceId || !cell || !coordinates(cell)))
    throw new McpError('Provide a source page and cell.', 'INVALID_SOURCE');
  const readScope = { ...access, capture: undefined, target: undefined };
  const original = await withPage(readScope, args.docId, store => {
    const map = existingMap(store);
    return map && shapeLabelBindings(map).get(args.elementId);
  });
  const changingIdentity =
    !!original &&
    (!link || original.sourceDocId !== newSourceId || original.cell !== cell);
  if (link && newSourceId) {
    assertVisible(access, newSourceId);
    if (!(await access.guard.can('Doc_Read', newSourceId)))
      throw new McpError('Source unavailable.', 'SOURCE_INACCESSIBLE');
  }
  const apply = (oldSource?: Store) => {
    // A later authority selection in a cross-page source may not change the
    // destination's revision. Generic single-document undo could then remove
    // the authoritative link. For a newly selected external source only,
    // require explicit preview/rebind instead of that unsafe undo.
    const canUndo =
      !link || newSourceId === args.docId || (!!original && !changingIdentity);
    return withPage(
      canUndo ? access : { ...access, capture: undefined },
      args.docId,
      store => {
        const preview = previewOnly(store, args);
        const shape = getSurfaceBlock(store)?.getElementById(args.elementId);
        if (!(shape instanceof ShapeElementModel) || shape.isLocked())
          throw new McpError('Select an unlocked shape.', 'INVALID_TARGET');
        const current = existingMap(store);
        const binding = current && shapeLabelBindings(current).get(shape.id);
        if (JSON.stringify(binding) !== JSON.stringify(original))
          throw new McpError(
            'The binding changed. Preview again.',
            'REVISION_CONFLICT'
          );
        if (original && changingIdentity) {
          const previous =
            original.sourceDocId === store.id ? store : oldSource;
          if (!previous)
            throw new McpError(
              'Original binding source unavailable.',
              'SOURCE_INACCESSIBLE'
            );
          assertReadableNow(access, previous.id);
          const map = existingMap(previous);
          const writer = JSON.stringify([
            store.id,
            'shape:' + shape.id,
            original.cell,
          ]);
          if (map && cellAuthority(map, original.cell) === writer)
            throw new McpError(
              'This shape owns the source of truth. Release or transfer authority first.',
              'CELL_LOCKED'
            );
        }
        if (link && newSourceId) assertReadableNow(access, newSourceId);
        const key = 'shape-label:' + shape.id;
        if (
          link &&
          current &&
          !current.has(key) &&
          shapeLabelBindings(current).size >= 100
        )
          throw new McpError('Too many linked shape labels.', 'CANVAS_LIMIT');
        const next = link
          ? {
              sourceDocId: newSourceId,
              cell,
              prefix: args.prefix,
              suffix: args.suffix,
            }
          : null;
        if (!preview)
          store.spaceDoc.transact(() => {
            if (next)
              spreadsheetMap(store.spaceDoc).set(key, JSON.stringify(next));
            else current?.delete(key);
          });
        return {
          docId: args.docId,
          elementId: shape.id,
          preview,
          revision: revisionOf(store.spaceDoc),
          binding: next,
        };
      },
      true
    );
  };
  if (!changingIdentity || !original || original.sourceDocId === args.docId)
    return apply();
  // Hold and verify the old source while the destination changes. If it is
  // unreadable we cannot prove we are not removing its exclusive owner.
  return withPage(readScope, original.sourceDocId, oldSource =>
    apply(oldSource)
  );
}
