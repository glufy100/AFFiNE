import type { CollectionService } from '@affine/core/modules/collection';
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
  tags: TagService;
  favorites: FavoriteService;
  collections: CollectionService;
  comments: DocCommentManagerService;
  snapshots: SnapshotHelper;
  synced: boolean;
};
export type Access = {
  services?: Services;
  session?: SessionLog;
  capture?: LocalMcpCall;
  grants?: () => { create: boolean; edit: boolean; delete: boolean };
  docs: DocsService;
  guard: GuardService;
  organize?: OrganizeService;
  setImage?: (data: string) => void;
  check: (write?: boolean) => void;
};

export class McpError extends Error {}

export function assertVisible(access: Access, id: string) {
  access.check();
  if (!access.docs.list.nonTrashDocsIds$.value.includes(id))
    throw new McpError('Document unavailable.');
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
    throw new McpError('Document unavailable.');
  assertVisible(access, id);
  const { doc, release } = docs.open(id);
  const stop = doc.addPriorityLoad(10);
  try {
    await doc.waitForSyncReady();
    if (
      write &&
      (doc.blockSuiteDoc.readonly || !(await guard.can('Doc_Update', id)))
    )
      throw new McpError('This document is read-only.');
    // Loading or checking permissions can outlive a session or a move to trash.
    assertVisible(access, id);
    access.check(write);
    if (
      access.capture &&
      'expectedRevision' in access.capture.args &&
      access.capture.args.expectedRevision &&
      access.capture.args.expectedRevision !==
        revisionOf(doc.blockSuiteDoc.spaceDoc)
    )
      throw new McpError(
        'Document changed. Read the current revision and retry.'
      );
    const execute = () => run(doc.blockSuiteDoc, doc.title$.value);
    if (write && access.capture && access.session)
      return await access.session.capture(
        doc.blockSuiteDoc,
        access.capture,
        () => docs.open(id).release,
        execute
      );
    return await execute();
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
