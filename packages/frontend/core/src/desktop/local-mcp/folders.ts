import type { FolderNode } from '@affine/core/modules/organize';

import { type Access, type Call, McpError, pageOf } from './access';

export async function folderTool(
  access: Access,
  call: Call<
    | 'list_folder'
    | 'create_folder'
    | 'link_document'
    | 'rename_folder'
    | 'move_folder_item'
    | 'remove_folder_item'
  >
) {
  const tree = access.organize?.folderTree;
  const { docs, guard } = access;
  const write = call.name !== 'list_folder';
  if (
    !tree ||
    !(await guard.can('Workspace_Organize_Read')) ||
    (write && !(await guard.can('Workspace_CreateDoc')))
  )
    throw new McpError('Folder access denied.');
  access.check(write);
  function get(id?: string, folder = true): FolderNode {
    const node = id ? tree?.folderNode$(id).value : tree?.rootFolder;
    if (!node || (folder && node.type$.value !== 'folder'))
      throw new McpError('Folder item unavailable.');
    return node;
  }
  const canRead = async (id: string) =>
    docs.list.nonTrashDocsIds$.value.includes(id) &&
    (await guard.can('Doc_Read', id));
  if (call.name === 'list_folder') {
    const { folderId, offset } = call.args;
    const page = pageOf(get(folderId).sortedChildren$.value, offset, 30);
    const items = [];
    for (const node of page.results) {
      const info = node.info$.value;
      if (info?.type === 'folder')
        items.push({ itemId: info.id, folderId: info.id, name: info.data });
      if (info?.type === 'doc' && (await canRead(info.data)))
        items.push({
          itemId: info.id,
          docId: info.data,
          title: docs.list.doc$(info.data).value?.title$.value,
        });
      access.check();
    }
    return { items, nextOffset: page.nextOffset };
  }
  if (call.name === 'create_folder') {
    const parent = get(call.args.parentId);
    return {
      folderId: parent.createFolder(call.args.name, parent.indexAt('after')),
    };
  }
  if (call.name === 'link_document') {
    const { folderId, docId } = call.args;
    if (!(await canRead(docId))) throw new McpError('Document unavailable.');
    access.check(true);
    const folder = get(folderId);
    if (
      !folder.children$.value.some(
        n => n.type$.value === 'doc' && n.data$.value === docId
      )
    )
      folder.createLink('doc', docId, folder.indexAt('after'));
    return { folderId, docId };
  }
  if (call.name === 'rename_folder') {
    get(call.args.folderId).rename(call.args.name);
    return { folderId: call.args.folderId };
  }
  const { itemId } = call.args;
  const item = get(itemId, false);
  const info = item.info$.value;
  if (
    !info ||
    !(
      info.type === 'folder' ||
      (info.type === 'doc' && (await canRead(info.data)))
    )
  )
    throw new McpError('Choose a folder or readable page link.');
  access.check(true);
  if (call.name === 'remove_folder_item') {
    if (item.children$.value.length)
      throw new McpError('Empty this folder first.');
    item.delete();
    return { removed: itemId };
  }
  const parent = get(call.args.parentId);
  if (
    parent.id === itemId ||
    (parent.id && item.contains(parent.id)) ||
    (!parent.id && info.type !== 'folder')
  )
    throw new McpError('Invalid folder destination.');
  parent.moveHere(itemId, parent.indexAt('after'));
  return { itemId, parentId: parent.id };
}
