import {
  canvasLabelBindingKey,
  canvasLabelBindings,
  cellAuthority,
  connectorLabelBindings,
  frameLabelBindings,
  groupLabelBindings,
  shapeLabelBindings,
} from '@affine/core/components/spreadsheet/live-values';
import { coordinates } from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorElementModel,
  FrameBlockModel,
  GroupElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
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

function bindingFor(
  map: ReturnType<typeof existingMap>,
  kind: 'shape' | 'connector' | 'group' | 'frame',
  id: string
) {
  if (!map) return;
  return (
    kind === 'shape'
      ? shapeLabelBindings(map)
      : kind === 'group'
        ? groupLabelBindings(map)
        : kind === 'frame'
          ? frameLabelBindings(map)
          : connectorLabelBindings(map)
  ).get(id);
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
  const getTarget = (store: Store) => {
    const primitive = getSurfaceBlock(store)?.getElementById(args.elementId);
    if (primitive) return primitive;
    const block = store.getModelById(args.elementId);
    return block instanceof FrameBlockModel &&
      block.parent?.flavour === 'affine:surface'
      ? block
      : undefined;
  };
  const original = await withPage(readScope, args.docId, store => {
    const map = existingMap(store);
    const element = getTarget(store);
    const kind =
      element instanceof ShapeElementModel
        ? 'shape'
        : element instanceof ConnectorElementModel
          ? 'connector'
          : element instanceof GroupElementModel
            ? 'group'
            : element instanceof FrameBlockModel
              ? 'frame'
              : undefined;
    if (!kind)
      throw new McpError(
        'Select a shape, connector, group or frame.',
        'INVALID_TARGET'
      );
    const binding = bindingFor(map, kind, args.elementId);
    if (map?.has(canvasLabelBindingKey(kind, args.elementId)) && !binding)
      throw new McpError(
        'Malformed or excessive binding metadata; review in the editor.',
        'INVALID_SOURCE'
      );
    return { kind, binding } as const;
  });
  const kind = original.kind;
  const old = original.binding;
  const changingIdentity =
    !!old && (!link || old.sourceDocId !== newSourceId || old.cell !== cell);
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
      !link || newSourceId === args.docId || (!!old && !changingIdentity);
    return withPage(
      canUndo ? access : { ...access, capture: undefined },
      args.docId,
      store => {
        const preview = previewOnly(store, args);
        const element = getTarget(store);
        if (
          !element ||
          element.isLocked() ||
          (kind === 'shape' && !(element instanceof ShapeElementModel)) ||
          (kind === 'connector' &&
            !(element instanceof ConnectorElementModel)) ||
          (kind === 'group' && !(element instanceof GroupElementModel)) ||
          (kind === 'frame' && !(element instanceof FrameBlockModel))
        )
          throw new McpError(
            'Select an unlocked shape, connector, group or frame.',
            'INVALID_TARGET'
          );
        const current = existingMap(store);
        const binding = bindingFor(current, kind, element.id);
        if (JSON.stringify(binding) !== JSON.stringify(old))
          throw new McpError(
            'The binding changed. Preview again.',
            'REVISION_CONFLICT'
          );
        if (old && changingIdentity) {
          const previous = old.sourceDocId === store.id ? store : oldSource;
          if (!previous)
            throw new McpError(
              'Original binding source unavailable.',
              'SOURCE_INACCESSIBLE'
            );
          assertReadableNow(access, previous.id);
          const map = existingMap(previous);
          const writer = JSON.stringify([
            store.id,
            kind + ':' + element.id,
            old.cell,
          ]);
          if (map && cellAuthority(map, old.cell) === writer)
            throw new McpError(
              'This canvas label owns the source of truth. Release or transfer authority first.',
              'CELL_LOCKED'
            );
        }
        if (link && newSourceId) assertReadableNow(access, newSourceId);
        const key = canvasLabelBindingKey(kind, element.id);
        if (link && current) {
          const active = canvasLabelBindings(current);
          const activeBinding = active.get(element.id);
          if (activeBinding && activeBinding.kind !== kind)
            throw new McpError(
              'Conflicting canvas label metadata.',
              'INVALID_TARGET'
            );
          if (
            !activeBinding &&
            (kind === 'group'
              ? groupLabelBindings(current).size
              : kind === 'frame'
                ? frameLabelBindings(current).size
                : [...active.values()].filter(
                    binding =>
                      binding.kind === 'shape' || binding.kind === 'connector'
                  ).length) >= 100
          )
            throw new McpError(
              'Too many linked canvas labels.',
              'CANVAS_LIMIT'
            );
        }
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
          elementId: element.id,
          elementKind: kind,
          preview,
          revision: revisionOf(store.spaceDoc),
          binding: next,
        };
      },
      true
    );
  };
  if (!changingIdentity || !old || old.sourceDocId === args.docId)
    return apply();
  // Hold and verify the old source while the destination changes. If it is
  // unreadable we cannot prove we are not removing its exclusive owner.
  return withPage(readScope, old.sourceDocId, oldSource => apply(oldSource));
}
