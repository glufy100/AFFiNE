import {
  captureGroupCell,
  groupCellReference,
} from '@affine/core/blocksuite/group-instance/cell-edit';
import { collectGroupBindings } from '@affine/core/blocksuite/group-instance/live-bindings';
import {
  ComponentInstanceModel,
  validComponentSource,
} from '@affine/core/blocksuite/group-instance/model';
import {
  captureGroupGeometry,
  captureGroupLabel,
  captureGroupShapeProperty,
  groupBindingMembers,
  projectGroup,
} from '@affine/core/blocksuite/group-instance/projection';
import { canvasLabelBindingKey } from '@affine/core/components/spreadsheet/live-values';
import { writePolicy } from '@affine/core/components/spreadsheet/sheet-layout';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import {
  canvasStyleBindingKey,
  parseCanvasStyleValue,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertReadableNow,
  assertWritableNow,
  checkRevision,
  McpError,
  pageOf,
  withPage,
} from './access';
import { revisionOf } from './revision';

type InstanceRequest = {
  docId: string;
  blockId: string;
  expectedRevision?: string;
};
type Loaded = {
  destination: Store;
  definition: Store;
  groupId: string;
  blockId: string;
  current: () => boolean;
  scope: Access;
};
function withInstance<T>(
  access: Access,
  args: InstanceRequest,
  edit: boolean,
  run: (loaded: Loaded) => T
) {
  const scope = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scope, args.docId, destination => {
    const instance = destination.getModelById(args.blockId);
    if (
      !(instance instanceof ComponentInstanceModel) ||
      instance.parent?.flavour !== 'affine:surface' ||
      !validComponentSource(instance.props.source, destination.workspace.id)
    )
      throw new McpError('Instance unavailable.', 'INVALID_TARGET');
    const ref = { ...instance.props.source };
    const expectedRef = JSON.stringify(ref);
    const use = async (definition: Store) => {
      const current = () =>
        destination.getModelById(instance.id) === instance &&
        instance.parent?.flavour === 'affine:surface' &&
        JSON.stringify(instance.props.source) === expectedRef &&
        definition.id === ref.docId &&
        definition.workspace.id === destination.workspace.id &&
        (!edit ||
          (!instance.isLocked() &&
            !destination.readonly &&
            !definition.readonly));
      if (edit) {
        if (!access.grants?.().edit)
          throw new McpError('Editing grant required.', 'FORBIDDEN');
        for (const id of new Set([destination.id, definition.id]))
          if (!(await access.guard.can('Doc_Update', id)))
            throw new McpError('Document is read-only.', 'DOCUMENT_READ_ONLY');
        assertWritableNow(access, destination);
        assertWritableNow(access, definition);
      }
      assertReadableNow(access, destination.id);
      assertReadableNow(access, definition.id);
      checkRevision(destination, args.expectedRevision);
      if (!current())
        throw new McpError(
          'Instance changed or locked. Inspect again.',
          'REVISION_CONFLICT'
        );
      if (!groupBindingMembers(definition, ref.groupId))
        throw new McpError('Group unavailable.', 'INVALID_GROUP');
      scope.readSources.add(definition.id);
      return run({
        destination,
        definition,
        groupId: ref.groupId,
        blockId: instance.id,
        current,
        scope,
      });
    };
    return ref.docId === destination.id
      ? use(destination)
      : withPage(scope, ref.docId, use);
  });
}
function revisions({ destination, definition, groupId, blockId }: Loaded) {
  return {
    docId: destination.id,
    revision: revisionOf(destination.spaceDoc),
    sourceDocId: definition.id,
    sourceRevision: revisionOf(definition.spaceDoc),
    groupId,
    blockId,
  };
}
export function listCanvasGroupMembers(
  access: Access,
  args: Args<'list_canvas_group_members'>
) {
  return withInstance(access, args, false, loaded => {
    const { definition, groupId } = loaded;
    const projection = projectGroup(definition, groupId);
    const members = groupBindingMembers(definition, groupId);
    if (!projection || !members)
      throw new McpError('Group unavailable.', 'INVALID_GROUP');
    const { refs } = collectGroupBindings(definition, members);
    // No overlay: every value is authored in the already authorized definition.
    // Never pass a source sheet's projected label or value into this list.
    const bound = (memberId: string) =>
      refs.filter(ref => ref.member.id === memberId).map(ref => ref.field);
    const rows = [
      ...projection.shapes.map(
        ({
          id,
          shape,
          bounds,
          label,
          styleFields,
          editable,
          geometryEditable,
          fill,
          stroke,
          width,
        }) => ({
          memberId: id,
          kind: 'shape' as const,
          shape,
          bounds,
          authoredLabel: label,
          authoredFill: fill,
          authoredStroke: stroke,
          authoredWidth: width,
          editableFields: [
            ...(editable ? ['label'] : []),
            ...styleFields,
            ...(geometryEditable ? ['bounds'] : []),
          ],
          boundFields: bound(id),
        })
      ),
      ...projection.connectors.map(({ id, label, stroke, width }) => ({
        memberId: id,
        kind: 'connector' as const,
        authoredLabel: label,
        authoredStroke: stroke,
        authoredWidth: width,
        editableFields: [],
        boundFields: bound(id),
      })),
    ];
    return {
      ...revisions(loaded),
      ...pageOf(rows, args.offset),
      authoredOnly: true,
    };
  });
}
function requireExpected(args: {
  preview?: boolean;
  expectedRevision?: string;
  expectedSourceRevision?: string;
  expectedSourceDocId?: string;
}) {
  if (
    args.preview === false &&
    (!args.expectedRevision ||
      !args.expectedSourceRevision ||
      !args.expectedSourceDocId)
  )
    throw new McpError(
      'Preview first and supply both document revisions and expectedSourceDocId.',
      'REVISION_REQUIRED'
    );
}
function checkDefinition(
  loaded: Loaded,
  args: { expectedSourceRevision?: string; expectedSourceDocId?: string }
) {
  if (
    args.expectedSourceDocId &&
    args.expectedSourceDocId !== loaded.definition.id
  )
    throw new McpError(
      'Group definition changed. Preview again.',
      'REVISION_CONFLICT'
    );
  checkRevision(loaded.definition, args.expectedSourceRevision);
}
export async function changeCanvasGroupMember(
  access: Access,
  args: Args<'change_canvas_group_member'>
) {
  requireExpected(args);
  const preview = args.preview !== false;
  return withInstance(access, args, true, loaded => {
    checkDefinition(loaded, args);
    const { definition, groupId } = loaded;
    const { field, value } = args.change;
    if (field === 'bounds') {
      const capture = captureGroupGeometry(definition, groupId, args.memberId);
      if (!capture)
        throw new McpError(
          'Member geometry is unavailable or protected.',
          'INVALID_TARGET'
        );
      if (preview)
        return {
          ...revisions(loaded),
          preview,
          memberId: args.memberId,
          field,
          expected: capture.expected,
          proposed: value,
          warning:
            'Prospective geometry and native text sizing are checked on apply.',
        };
      if (!capture.write(value))
        throw new McpError(
          'Geometry refused or changed. Inspect before retrying.',
          'REVISION_CONFLICT'
        );
      const fresh = projectGroup(definition, groupId)?.shapes.find(
        shape => shape.id === args.memberId
      );
      if (!fresh)
        throw new McpError(
          'Geometry changed after application. Inspect again.',
          'PARTIAL_COMMIT'
        );
      return {
        ...revisions(loaded),
        preview,
        memberId: args.memberId,
        field,
        bounds: fresh.bounds,
      };
    }
    const capture =
      field === 'label'
        ? captureGroupLabel(definition, groupId, args.memberId)
        : captureGroupShapeProperty(definition, groupId, args.memberId, field);
    if (!capture)
      throw new McpError(
        'Member field is unavailable, locked or bound to a sheet.',
        'INVALID_TARGET'
      );
    const next = String(value);
    if (preview)
      return {
        ...revisions(loaded),
        preview,
        memberId: args.memberId,
        field,
        expected: capture.expected,
        proposed: value,
      };
    if (!capture.write(next))
      throw new McpError(
        'Member field refused or changed. Inspect before retrying.',
        'REVISION_CONFLICT'
      );
    return {
      ...revisions(loaded),
      preview,
      memberId: args.memberId,
      field,
      value,
    };
  });
}

type LinkedRequest = Args<'inspect_canvas_group_linked_cell'>;
function withLinked<T>(
  access: Access,
  args: LinkedRequest,
  edit: boolean,
  run: (
    loaded: Loaded,
    sheet: Store,
    ref: NonNullable<ReturnType<typeof groupCellReference>>,
    capture: NonNullable<ReturnType<typeof captureGroupCell>>,
    writer: string
  ) => T
) {
  return withInstance(access, args, edit, async loaded => {
    const { definition, destination, groupId, blockId, scope, current } =
      loaded;
    const member = groupBindingMembers(definition, groupId)?.find(
      member => member.id === args.memberId
    );
    if (!member)
      throw new McpError('Choose an actual group member.', 'INVALID_TARGET');
    if (
      args.field !== 'label' &&
      ((member.kind === 'shape' && args.field === 'stroke') ||
        (member.kind === 'connector' &&
          (args.field === 'fillColor' || args.field === 'strokeColor')))
    )
      throw new McpError('Invalid bound member field.', 'INVALID_TARGET');
    const key =
      args.field === 'label'
        ? canvasLabelBindingKey(member.kind, member.id)
        : canvasStyleBindingKey(member.kind, member.id, args.field);
    const first = groupCellReference(definition, groupId, key);
    if (!first)
      throw new McpError('No supported member binding.', 'INVALID_TARGET');
    const read = async (sheet: Store) => {
      if (edit) {
        if (!(await access.guard.can('Doc_Update', sheet.id)))
          throw new McpError(
            'Canonical sheet is read-only.',
            'DOCUMENT_READ_ONLY'
          );
        for (const store of [definition, destination, sheet])
          assertWritableNow(access, store);
      } else
        for (const store of [definition, destination, sheet])
          assertReadableNow(access, store.id);
      const ref = groupCellReference(definition, groupId, key);
      if (
        !ref ||
        ref.raw !== first.raw ||
        ref.sourceDocId !== sheet.id ||
        sheet.workspace.id !== definition.workspace.id ||
        !current()
      )
        throw new McpError(
          'Group binding changed. Inspect again.',
          'REVISION_CONFLICT'
        );
      scope.readSources?.add(sheet.id);
      const writer = JSON.stringify([
        destination.id,
        'group-instance:' + blockId,
        definition.id,
        key,
      ]);
      const stillCurrent = () =>
        current() &&
        [destination, definition, sheet].every(
          store =>
            access.docs.list.nonTrashDocsIds$.value.includes(store.id) &&
            access.guard.can$('Doc_Read', store.id).value === true &&
            (!edit ||
              (!store.readonly &&
                access.guard.can$('Doc_Update', store.id).value === true))
        ) &&
        (!edit || access.grants?.().edit === true);
      const capture = captureGroupCell(
        definition,
        groupId,
        key,
        sheet,
        stillCurrent,
        writer
      );
      if (!capture)
        throw new McpError(
          'Cell is unavailable, exclusive, linked, formula-based, merged or protected.',
          'CELL_LOCKED'
        );
      return run(loaded, sheet, ref, capture, writer);
    };
    return first.sourceDocId === destination.id
      ? read(destination)
      : first.sourceDocId === definition.id
        ? read(definition)
        : withPage(scope, first.sourceDocId, read);
  });
}
export function inspectCanvasGroupLinkedCell(
  access: Access,
  args: LinkedRequest
) {
  return withLinked(access, args, false, (loaded, sheet, ref, capture) => ({
    ...revisions(loaded),
    sheetDocId: sheet.id,
    sheetRevision: revisionOf(sheet.spaceDoc),
    cell: capture.cell,
    memberId: args.memberId,
    field: ref.field,
    value: capture.expected,
    authority: 'shared',
  }));
}
export async function changeCanvasGroupLinkedCell(
  access: Access,
  args: Args<'change_canvas_group_linked_cell'>
) {
  requireExpected(args);
  const preview = args.preview !== false;
  if (!preview && (!args.expectedSheetDocId || !args.expectedSheetRevision))
    throw new McpError(
      'Preview first and supply the canonical sheet ID and revision.',
      'REVISION_REQUIRED'
    );
  return withLinked(
    access,
    args,
    true,
    (loaded, sheet, ref, capture, writer) => {
      checkDefinition(loaded, args);
      if (!preview && args.expectedSheetDocId !== sheet.id)
        throw new McpError(
          'Canonical sheet changed. Preview again.',
          'REVISION_CONFLICT'
        );
      if (!preview) checkRevision(sheet, args.expectedSheetRevision);
      const value = args.value;
      if (
        value.length > 512 ||
        value.trimStart().startsWith('=') ||
        (ref.field !== 'label' &&
          parseCanvasStyleValue(ref.field, value) === undefined) ||
        !writePolicy(spreadsheetMap(sheet.spaceDoc), writer)(ref.cell, value)
      )
        throw new McpError(
          'Invalid literal or sheet validation failed.',
          'CELL_VALIDATION'
        );
      const result = () => ({
        ...revisions(loaded),
        sheetDocId: sheet.id,
        sheetRevision: revisionOf(sheet.spaceDoc),
        cell: capture.cell,
        memberId: args.memberId,
        field: ref.field,
        authority: 'shared',
      });
      if (preview)
        return {
          ...result(),
          preview,
          value: capture.expected,
          proposedValue: value,
        };
      if (!capture.write(value))
        throw new McpError(
          'Shared cell changed or refused. Inspect again.',
          'REVISION_CONFLICT'
        );
      if ((spreadsheetMap(sheet.spaceDoc).get(ref.cell) ?? '') !== value)
        throw new McpError(
          'Concurrent source update. Inspect again.',
          'PARTIAL_COMMIT'
        );
      return { ...result(), preview, value };
    }
  );
}
