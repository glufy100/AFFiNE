import { type Access, type Call, McpError, pageOf, withPage } from './access';
import { walk } from './blocks';

type Management = Call<
  | 'list_organization'
  | 'create_collection'
  | 'create_tag'
  | 'rename_collection'
  | 'rename_tag'
  | 'set_collection'
  | 'set_tag'
  | 'set_favorite'
>;

export async function organize(access: Access, call: Management) {
  const { services, guard } = access;
  if (!services || !(await guard.can('Workspace_Organize_Read')))
    throw new McpError('Organization unavailable.');
  const { collections, tags, favorites } = services;
  const list = tags.tagList;
  const fav = favorites.favoriteList;
  access.check(call.name !== 'list_organization');
  if (call.name === 'list_organization') {
    const page = pageOf(
      [
        ...list.tags$.value.map(t => ({
          type: 'tag' as const,
          id: t.id,
          name: t.value$.value,
        })),
        ...collections.collectionMetas$.value.map(c => ({
          type: 'collection' as const,
          id: c.id,
          name: c.name,
        })),
      ],
      call.args.offset
    );
    const id = call.args.docId;
    if (!id) return page;
    return withPage(access, id, () => ({
      ...page,
      favorite: fav.isFavorite$('doc', id).value,
      results: page.results.map(t => ({
        ...t,
        assigned:
          t.type === 'tag'
            ? list.tagIdsByPageId$(id).value.includes(t.id)
            : collections
                .collection$(t.id)
                .value?.allowList$.value?.includes(id),
      })),
    }));
  }
  if (call.name === 'set_favorite') {
    const { docId, enabled } = call.args;
    return withPage(access, docId, () => {
      access.check(true);
      if (enabled) fav.add('doc', docId);
      else fav.remove('doc', docId);
      return { docId, enabled };
    });
  }
  const create =
    call.name === 'create_tag' || call.name === 'create_collection';
  if (
    !(await guard.can(
      create ? 'Workspace_Properties_Create' : 'Workspace_Properties_Update'
    ))
  )
    throw new McpError('Cannot change workspace organization.');
  access.check(true);
  if (call.name === 'create_tag') {
    const { name, color } = call.args;
    return {
      tagId: list.createTag(
        name,
        tags.tagColors.find(pair => pair[0] === color)?.[1] ??
          tags.randomTagColor()
      ).id,
    };
  }
  if (call.name === 'create_collection')
    return {
      collectionId: collections.createCollection({ name: call.args.name }),
    };
  if (call.name === 'rename_tag' || call.name === 'set_tag') {
    const tag = list.tagByTagId$(call.args.tagId).value;
    if (!tag) throw new McpError('Unknown tag.');
    if (call.name === 'rename_tag') {
      tag.rename(call.args.name);
      return { tagId: tag.id };
    }
    const { docId, enabled } = call.args;
    if (!(await guard.can('Doc_Properties_Update', docId)))
      throw new McpError('Cannot change tags.');
    return withPage(
      access,
      docId,
      () => {
        if (enabled) tag.tag(docId);
        else tag.untag(docId);
        return { tagId: tag.id, docId, enabled };
      },
      true
    );
  }
  const { collectionId } = call.args;
  if (!collections.collection$(collectionId).value)
    throw new McpError('Unknown collection.');
  if (call.name === 'rename_collection') {
    collections.updateCollection(collectionId, { name: call.args.name });
    return { collectionId };
  }
  const { docId, enabled } = call.args;
  return withPage(access, docId, () => {
    access.check(true);
    if (enabled) collections.addDocToCollection(collectionId, docId);
    else collections.removeDocFromCollection(collectionId, docId);
    return { docId, collectionId, enabled };
  });
}

export async function findLinks(
  access: Access,
  { docId, offset }: Call<'find_links'>['args']
) {
  const ids = access.docs.list.nonTrashDocsIds$.value;
  const refs = (id: string) =>
    withPage(access, id, store => {
      const linked = new Set<string>();
      for (const block of walk(store)) {
        for (const delta of block.text?.toDelta() ?? []) {
          const ref = (
            delta.attributes as { reference?: { pageId?: string } } | undefined
          )?.reference;
          if (ref?.pageId) linked.add(ref.pageId);
        }
      }
      return linked;
    });
  const outgoing = await refs(docId);
  const page = pageOf(ids, offset, 10);
  const results = [];
  for (const id of page.results) {
    if (id === docId || !(await access.guard.can('Doc_Read', id))) continue;
    const incoming = (await refs(id)).has(docId);
    if (incoming || outgoing.has(id))
      results.push({
        docId: id,
        incoming,
        outgoing: outgoing.has(id),
        title: access.docs.list.doc$(id).value?.title$.value,
      });
  }
  return { ...page, results };
}
