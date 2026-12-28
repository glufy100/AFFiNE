import type {
  CollectionService,
  PinnedCollectionService,
} from '@affine/core/modules/collection';
import type { DocCommentManagerService } from '@affine/core/modules/comment/services/doc-comment-manager';
import type { SnapshotHelper } from '@affine/core/modules/comment/services/snapshot-helper';
import type { DocsService } from '@affine/core/modules/doc';
import type { FavoriteService } from '@affine/core/modules/favorite';
import type { OrganizeService } from '@affine/core/modules/organize';
import type { GuardService } from '@affine/core/modules/permissions';
import type { TagService } from '@affine/core/modules/tag';
import type { LocalMcpCall } from '@affine/electron-api';
import type { Store } from '@blocksuite/affine/store';

import { revisionOf } from './revision';
import type { SessionLog } from './session';

export type Call<K extends LocalMcpCall['name']> = Extract<
  LocalMcpCall,
  { name: K }
>;
export type Args<K extends LocalMcpCall['name']> = Call<K>['args'];
export type Services = {
  workspaceId?: string;
  status?: () => Promise<unknown>;
  tags: TagService;
  favorites: FavoriteService;
  collections: CollectionService;
  pinned?: PinnedCollectionService;
  comments: DocCommentManagerService;
  snapshots: SnapshotHelper;
  synced: boolean;
};
export type Access = {
  services?: Services;
  session?: SessionLog;
  capture?: LocalMcpCall;
  target?: {
    docId: string;
    expectedRevision?: string;
    revision?: string;
    changeId?: string;
  };
  grants?: () => { create: boolean; edit: boolean; delete: boolean };
  // Source pages whose content contributes to this read response. Recheck
  // them after the final asynchronous target permission check, too.
  readSources?: Set<string>;
  docs: DocsService;
  guard: GuardService;
  organize?: OrganizeService;
  setImage?: (data: string) => void;
  check: (write?: boolean) => void;
};

export class McpError extends Error {
  constructor(
    message: string,
    readonly code = 'INVALID_OPERATION',
    readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}
export function checkRevision(store: Store, expected?: string) {
  if (expected && revisionOf(store.spaceDoc) !== expected)
    throw new McpError(
      'Document changed. Read the current revision and retry.',
      'REVISION_CONFLICT',
      { field: 'expectedRevision', revision: revisionOf(store.spaceDoc) }
    );
}

// A missing flag must never turn a dry run into a write.
export function previewOnly(
  store: Store,
  args: { preview?: boolean; expectedRevision?: string }
) {
  if (args.preview !== false) return true;
  if (!args.expectedRevision)
    throw new McpError(
      'Preview first and supply expectedRevision.',
      'REVISION_REQUIRED',
      { field: 'expectedRevision' }
    );
  checkRevision(store, args.expectedRevision);
  return false;
}

export function assertVisible(access: Access, id: string) {
  access.check();
  if (!access.docs.list.nonTrashDocsIds$.value.includes(id))
    throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
}

// Verify the latest observed permission immediately before using a loaded page.
// Asynchronous permission checks alone can outlive a revocation event.
export function assertReadableNow(access: Access, id: string) {
  assertVisible(access, id);
  if (access.guard.can$('Doc_Read', id).value !== true)
    throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
}

export function assertWritableNow(access: Access, store: Store) {
  assertReadableNow(access, store.id);
  access.check(true);
  if (
    store.readonly ||
    access.guard.can$('Doc_Update', store.id).value !== true
  )
    throw new McpError('This document is read-only.', 'DOCUMENT_READ_ONLY');
}

export async function withPage<T>(
  access: Access,
  id: string,
  run: (store: Store, title: string) => T,
  write = false
) {
  const { docs, guard } = access;
  assertVisible(access, id);
  if (!(await guard.can('Doc_Read', id)))
    throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
  assertVisible(access, id);
  const { doc, release } = docs.open(id);
  const stop = doc.addPriorityLoad(10);
  try {
    await doc.waitForSyncReady();
    if (!(await guard.can('Doc_Read', id)))
      throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
    if (
      write &&
      (doc.blockSuiteDoc.readonly || !(await guard.can('Doc_Update', id)))
    )
      throw new McpError('This document is read-only.', 'DOCUMENT_READ_ONLY');
    // Loading or checking permissions can outlive a session or a move to trash.
    assertVisible(access, id);
    access.check(write);
    const target = access.target?.docId === id ? access.target : undefined;
    checkRevision(doc.blockSuiteDoc, target?.expectedRevision);
    const execute = () => {
      if (write) assertWritableNow(access, doc.blockSuiteDoc);
      else assertReadableNow(access, id);
      return run(doc.blockSuiteDoc, doc.title$.value);
    };
    const value =
      write && access.capture && access.session
        ? await access.session.capture(
            doc.blockSuiteDoc,
            access.capture,
            () => docs.open(id).release,
            execute,
            changeId => {
              if (
                target &&
                (access.capture?.name === 'batch_blocks' ||
                  access.capture?.name === 'layout_canvas' ||
                  access.capture?.name === 'batch_canvas' ||
                  access.capture?.name === 'bind_canvas_label')
              )
                target.changeId = changeId;
            }
          )
        : await execute();
    if (!write) {
      if (!(await guard.can('Doc_Read', id)))
        throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
      assertReadableNow(access, id);
      for (const source of access.readSources ?? []) {
        if (source === id) continue;
        assertVisible(access, source);
        if (guard.can$('Doc_Read', source).value !== true)
          throw new McpError('Linked source access changed.', 'FORBIDDEN');
      }
    }
    if (target && doc.blockSuiteDoc.spaceDoc)
      target.revision = revisionOf(doc.blockSuiteDoc.spaceDoc);
    return value;
  } finally {
    stop();
    release();
  }
}

export function requireBlock(store: Store, id: string, flavour?: string) {
  const model = store.getModelById(id);
  if (!model || (flavour && model.flavour !== flavour))
    throw new McpError('Block unavailable or wrong type.');
  return model;
}

export function container(store: Store, parentId?: string, nested = false) {
  const parent = parentId
    ? requireBlock(store, parentId)
    : store.root?.children.find(n => n.flavour === 'affine:note');
  if (
    !parent ||
    !(
      ['affine:note', 'affine:column'].includes(parent.flavour) ||
      (nested &&
        ['affine:paragraph', 'affine:list'].includes(parent.flavour) &&
        parent.parent?.flavour !== 'affine:database')
    )
  )
    throw new McpError('Choose a note or column on this page.');
  return parent;
}

export function pageOf<T>(items: readonly T[], offset = 0, size = 40) {
  const results = items.slice(offset, offset + size);
  return {
    results,
    nextOffset:
      offset + results.length < items.length ? offset + results.length : null,
  };
}
