import {
  cellAuthority,
  connectorStyleBindingKey,
  connectorStyleBindings,
  shapeStyleBindingKey,
  shapeStyleBindings,
} from '@affine/core/components/spreadsheet/live-values';
import { coordinates } from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorElementModel,
  type ConnectorStyleField,
  ShapeElementModel,
  type ShapeStyleField,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertWritableNow,
  checkRevision,
  McpError,
  withPage,
} from './access';
import { revisionOf } from './revision';

export function bindConnectorProperty(
  access: Access,
  args: Args<'bind_connector_property'>
) {
  return bindStyle(access, 'connector', args);
}
export function bindShapeProperty(
  access: Access,
  args: Args<'bind_shape_property'>
) {
  return bindStyle(access, 'shape', args);
}
function bindStyle(
  access: Access,
  kind: 'shape' | 'connector',
  args: Args<'bind_connector_property'> | Args<'bind_shape_property'>
) {
  const link = args.action === 'link';
  const cell = args.cell?.toUpperCase();
  if (link && (!args.sourceDocId || !cell || !coordinates(cell)))
    throw new McpError('Provide source page and cell.', 'INVALID_SOURCE');
  if (!link && (args.sourceDocId || cell))
    throw new McpError('Unlink uses the existing source.', 'INVALID_ARGUMENT');
  const key =
    kind === 'connector'
      ? connectorStyleBindingKey(
          args.elementId,
          args.property as ConnectorStyleField
        )
      : shapeStyleBindingKey(args.elementId, args.property as ShapeStyleField);
  const bindings =
    kind === 'connector' ? connectorStyleBindings : shapeStyleBindings;
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scoped, args.docId, async destination => {
    const property = () => {
      const element = getSurfaceBlock(destination)?.getElementById(
        args.elementId
      );
      if (
        !element ||
        (kind === 'connector'
          ? !(element instanceof ConnectorElementModel)
          : !(element instanceof ShapeElementModel)) ||
        element.isLocked()
      )
        throw new McpError(
          'Choose an unlocked canvas primitive.',
          'INVALID_TARGET'
        );
      const map = destination.spaceDoc.share.has(spreadsheetKey)
        ? spreadsheetMap(destination.spaceDoc)
        : undefined;
      return { map, old: map && bindings(map).get(key) };
    };
    const initial = property();
    if (initial.map?.has(key) && !initial.old)
      throw new McpError(
        'Malformed or excessive binding metadata; review in the editor.',
        'INVALID_SOURCE'
      );
    const old = initial.old;
    if (!link && !old)
      throw new McpError('Canvas property is not bound.', 'INVALID_TARGET');
    const sourceId = link ? args.sourceDocId : old?.sourceDocId;
    if (!sourceId) throw new McpError('Source missing.', 'INVALID_SOURCE');
    const changing =
      !!old && (!link || old.sourceDocId !== sourceId || old.cell !== cell);
    const runWith = async (source: Store, previous: Store | undefined) => {
      access.check(true);
      if (!access.grants?.().edit)
        throw new McpError('Editing grant required.', 'FORBIDDEN');
      if (!(await access.guard.can('Doc_Update', destination.id)))
        throw new McpError('Destination is read-only.', 'DOCUMENT_READ_ONLY');
      assertWritableNow(access, destination);
      assertReadableNow(access, source.id);
      if (previous) assertReadableNow(access, previous.id);
      const current = property();
      if (JSON.stringify(current.old) !== JSON.stringify(old))
        throw new McpError(
          'Binding changed. Preview again.',
          'REVISION_CONFLICT'
        );
      const preview = args.preview !== false;
      if (!preview) {
        if (
          !args.expectedRevision ||
          !args.expectedSourceRevision ||
          (changing &&
            previous &&
            previous.id !== source.id &&
            !args.expectedPreviousSourceRevision)
        )
          throw new McpError(
            'Preview first and provide all affected document revisions.',
            'REVISION_REQUIRED'
          );
        checkRevision(destination, args.expectedRevision);
        checkRevision(source, args.expectedSourceRevision);
        if (changing && previous && previous.id !== source.id)
          checkRevision(previous, args.expectedPreviousSourceRevision);
      }
      if (changing && old && previous?.spaceDoc.share.has(spreadsheetKey)) {
        const writer = JSON.stringify([
          destination.id,
          kind + ':' + args.elementId + ':' + args.property,
          old.cell,
        ]);
        if (
          cellAuthority(spreadsheetMap(previous.spaceDoc), old.cell) === writer
        )
          throw new McpError(
            'Release or transfer source of truth first.',
            'CELL_LOCKED'
          );
      }
      if (link && !source.spaceDoc.share.has(spreadsheetKey))
        throw new McpError(
          'No spreadsheet on the source page.',
          'INVALID_SOURCE'
        );
      if (link && !old && current.map && bindings(current.map).size >= 100)
        throw new McpError(
          'Too many canvas property bindings.',
          'CANVAS_LIMIT'
        );
      scoped.readSources.add(source.id);
      if (previous) scoped.readSources.add(previous.id);
      const next = link && cell ? { sourceDocId: source.id, cell } : null;
      if (!preview)
        destination.spaceDoc.transact(() => {
          if (next)
            spreadsheetMap(destination.spaceDoc).set(key, JSON.stringify(next));
          else current.map?.delete(key);
        });
      return {
        docId: destination.id,
        elementId: args.elementId,
        property: args.property,
        preview,
        revision: revisionOf(destination.spaceDoc),
        sourceDocId: source.id,
        sourceRevision: revisionOf(source.spaceDoc),
        previousSourceRevision: previous && revisionOf(previous.spaceDoc),
        binding: next,
      };
    };
    const withPrevious = (source: Store) =>
      !changing || !old
        ? runWith(source, undefined)
        : old.sourceDocId === destination.id
          ? runWith(source, destination)
          : old.sourceDocId === source.id
            ? runWith(source, source)
            : withPage(scoped, old.sourceDocId, previous =>
                runWith(source, previous)
              );
    return sourceId === destination.id
      ? withPrevious(destination)
      : withPage(scoped, sourceId, withPrevious);
  });
}
