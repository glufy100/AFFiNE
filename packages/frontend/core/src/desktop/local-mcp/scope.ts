import { bindSources } from '@affine/core/components/spreadsheet/live-sources';
import { projections } from '@affine/core/components/spreadsheet/live-values';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';

import { getWorkspaceDocPath } from '../route-paths';
import {
  type Access,
  type Args,
  assertReadableNow,
  assertVisible,
  McpError,
  withPage,
} from './access';

// Only sources actually opened by the authorized live binding are included.
// Unavailable links are represented by placeholders, not by stored values.
export function projectedSourceIds(store: Store): string[] {
  if (!store.spaceDoc.share.has(spreadsheetKey)) return [];
  return [
    ...(projections(spreadsheetMap(store.spaceDoc))?.sources.keys() ?? []),
  ].filter(id => id !== store.id);
}

export async function readWithLinks<T>(
  access: Access,
  id: string,
  run: (store: Store, title: string) => T,
  write = false
) {
  if (write) return withPage(access, id, run, true);
  return withPage(access, id, async (store, title) => {
    if (
      !store.spaceDoc.share.has(spreadsheetKey) &&
      !store.getModelsByFlavour(['affine:chart']).length
    )
      return run(store, title);
    const binding = bindSources(store, access.docs, access.guard);
    try {
      await binding.ready;
      if (!(await access.guard.can('Doc_Read', id)))
        throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
      assertVisible(access, id);
      const sourceIds = projectedSourceIds(store);
      const result = await run(store, title);
      for (const source of sourceIds)
        if (
          !access.docs.list.nonTrashDocsIds$.value.includes(source) ||
          !access.guard.can$('Doc_Read', source).value
        )
          throw new McpError('Linked source access changed.', 'FORBIDDEN');
      for (const source of sourceIds) access.readSources?.add(source);
      return result;
    } finally {
      binding.release();
    }
  });
}

type Scope = Pick<
  Args<'doc_search'>,
  'workspaceId' | 'folderId' | 'tagId' | 'docId'
>;

export function checkWorkspace(access: Access, requested?: string) {
  access.check();
  if (requested && requested !== access.services?.workspaceId)
    throw new McpError(
      'Use the workspace connected to this session.',
      'WORKSPACE_MISMATCH'
    );
}

export function location(access: Access, docId: string) {
  const workspaceId = access.services?.workspaceId;
  return {
    workspaceId,
    docId,
    link: workspaceId
      ? getWorkspaceDocPath(
          encodeURIComponent(workspaceId),
          encodeURIComponent(docId)
        )
      : undefined,
  };
}

// Narrow the candidate list before opening pages. Membership in a folder or
// tag never grants document access. withPage checks each document separately.
export async function candidates(access: Access, args: Scope) {
  const { folderId, tagId, docId } = args;
  checkWorkspace(access, args.workspaceId);
  let ids = docId ? [docId] : [...access.docs.list.nonTrashDocsIds$.value];
  if (folderId || tagId) {
    if (!(await access.guard.can('Workspace_Organize_Read')))
      throw new McpError('Organization unavailable.', 'FORBIDDEN');
    access.check();
    if (folderId) {
      const root = access.organize?.folderTree.folderNode$(folderId).value;
      if (!root || root.type$.value !== 'folder')
        throw new McpError('Folder unavailable.', 'INVALID_SCOPE');
      const queue = [root],
        seen = new Set<string | null>(),
        members = new Set<string>();
      while (queue.length) {
        const folder = queue.pop();
        if (!folder || seen.has(folder.id)) continue;
        seen.add(folder.id);
        for (const node of folder.children$.value) {
          if (node.type$.value === 'folder') queue.push(node);
          else if (node.info$.value?.type === 'doc')
            members.add(node.info$.value.data);
        }
      }
      ids = ids.filter(id => members.has(id));
    }
    if (tagId) {
      const tags = access.services?.tags.tagList;
      if (!tags?.tagByTagId$(tagId).value)
        throw new McpError('Tag unavailable.', 'INVALID_SCOPE');
      ids = ids.filter(id => tags.tagIdsByPageId$(id).value.includes(tagId));
    }
  }
  return ids.sort();
}

// Keep the authorization check close to the reply as a scan can outlive
// an individual document handle, or a permission grant.
export async function verifyRead(access: Access, ids: Iterable<string>) {
  const requiredIds = new Set(ids);
  for (const id of requiredIds) {
    access.check();
    if (!(await access.guard.can('Doc_Read', id)))
      throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
    assertVisible(access, id);
  }
  // Earlier grants may have changed during the last asynchronous check.
  for (const id of requiredIds) assertReadableNow(access, id);
  access.check();
}
