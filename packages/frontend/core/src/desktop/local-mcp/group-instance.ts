import {
  ComponentInstanceModel,
  insertGroupInstance,
  validComponentSource,
  validInstanceBounds,
} from '@affine/core/blocksuite/group-instance/model';
import { inspectGroup } from '@affine/core/blocksuite/group-instance/projection';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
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

function eligible(store: Store, groupId: string) {
  const info = inspectGroup(store, groupId);
  if (!info)
    throw new McpError(
      'Group missing or unsupported. Choose a bounded native group containing only shapes and internal connectors.',
      'INVALID_GROUP'
    );
  return info;
}

export function inspectCanvasGroup(
  access: Access,
  args: Args<'inspect_canvas_group'>
) {
  return withPage(access, args.docId, store => ({
    docId: store.id,
    groupId: args.groupId,
    revision: revisionOf(store.spaceDoc),
    ...eligible(store, args.groupId),
  }));
}

export function inspectCanvasGroupInstance(
  access: Access,
  args: Args<'inspect_canvas_group_instance'>
) {
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scoped, args.docId, destination => {
    const sourceRef = () => {
      const block = destination.getModelById(args.blockId);
      if (
        !(block instanceof ComponentInstanceModel) ||
        block.parent?.flavour !== 'affine:surface' ||
        !validComponentSource(block.props.source, destination.workspace.id)
      )
        throw new McpError('Instance unavailable.', 'INVALID_TARGET');
      return block.props.source;
    };
    const ref = sourceRef();
    const read = (source: Store) => {
      assertReadableNow(access, destination.id);
      assertReadableNow(access, source.id);
      checkRevision(destination, args.expectedRevision);
      if (
        JSON.stringify(sourceRef()) !== JSON.stringify(ref) ||
        source.workspace.id !== destination.workspace.id
      )
        throw new McpError(
          'Instance changed. Inspect again.',
          'REVISION_CONFLICT'
        );
      scoped.readSources.add(source.id);
      return {
        docId: destination.id,
        blockId: args.blockId,
        groupId: ref.groupId,
        sourceDocId: source.id,
        sourceRevision: revisionOf(source.spaceDoc),
        revision: revisionOf(destination.spaceDoc),
        ...eligible(source, ref.groupId),
      };
    };
    return ref.docId === destination.id
      ? read(destination)
      : withPage(scoped, ref.docId, read);
  });
}

export async function placeCanvasGroupInstance(
  access: Access,
  args: Args<'place_canvas_group_instance'>
) {
  const preview = args.preview !== false;
  if (!validInstanceBounds(args.bounds))
    throw new McpError('Invalid instance bounds.', 'INVALID_BOUNDS');
  if (!access.grants?.().create || !access.grants?.().edit)
    throw new McpError('Creation and editing grants required.', 'FORBIDDEN');
  if (!preview && (!args.expectedRevision || !args.expectedSourceRevision))
    throw new McpError(
      'Preview first and supply both document revisions.',
      'REVISION_REQUIRED'
    );
  const scoped = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  return withPage(scoped, args.docId, destination => {
    const place = async (source: Store) => {
      access.check(true);
      if (!access.grants?.().create || !access.grants?.().edit)
        throw new McpError(
          'Creation and editing grants required.',
          'FORBIDDEN'
        );
      if (!(await access.guard.can('Doc_Update', destination.id)))
        throw new McpError('Destination is read-only.', 'DOCUMENT_READ_ONLY');
      assertWritableNow(access, destination);
      assertReadableNow(access, source.id);
      if (
        destination.workspace.id !== source.workspace.id ||
        !getSurfaceBlock(destination)
      )
        throw new McpError(
          'Choose a canvas within this workspace.',
          'INVALID_TARGET'
        );
      checkRevision(destination, args.expectedRevision);
      checkRevision(source, args.expectedSourceRevision);
      const info = eligible(source, args.groupId);
      const ref = {
        workspaceId: destination.workspace.id,
        docId: source.id,
        groupId: args.groupId,
      };
      scoped.readSources.add(source.id);
      let blockId: string | undefined;
      if (!preview) {
        blockId = insertGroupInstance(destination, ref, args.bounds);
        if (!blockId)
          throw new McpError('Could not place instance.', 'INVALID_TARGET');
      }
      return {
        docId: destination.id,
        revision: revisionOf(destination.spaceDoc),
        sourceDocId: source.id,
        sourceRevision: revisionOf(source.spaceDoc),
        groupId: args.groupId,
        preview,
        blockId,
        bounds: args.bounds,
        memberCount: info.memberCount,
      };
    };
    return args.sourceDocId === destination.id
      ? place(destination)
      : withPage(scoped, args.sourceDocId, place);
  });
}
