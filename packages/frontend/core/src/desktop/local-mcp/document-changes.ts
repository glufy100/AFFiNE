import { type Access, type Args, McpError, withPage } from './access';
import { revisionOf } from './revision';
import { candidates, location, verifyRead } from './scope';

type CheckpointEntry = { docId: string; revision: string };

// A caller owns its baseline, not the workspace. Only revision identifiers,
// never content or old titles, need to be retained between visits.
export async function listDocumentChanges(
  access: Access,
  args: Args<'list_document_changes'>
) {
  const workspaceId = access.services?.workspaceId;
  if (
    !workspaceId ||
    (args.checkpoint && args.checkpoint.workspaceId !== workspaceId)
  )
    throw new McpError(
      'Checkpoint belongs to a different workspace.',
      'WORKSPACE_MISMATCH'
    );
  const prior = new Map(
    args.checkpoint?.entries.map(entry => [entry.docId, entry.revision])
  );
  if (prior.size !== (args.checkpoint?.entries.length ?? 0))
    throw new McpError('Duplicate checkpoint entries.', 'INVALID_ARGUMENT');

  const ids = await candidates(access, args);
  const start = args.offset ?? 0;
  const limit = Math.min(args.limit ?? 20, 30);
  const started = Date.now();
  let next = start;
  const entries: CheckpointEntry[] = [];
  const results: Array<
    ReturnType<typeof location> & {
      title: string;
      revision: string;
      change: 'changed' | 'newlyObserved';
      updatedAt?: number;
    }
  > = [];
  // Bound work, not just the number of matches. A client can merge all
  // checkpoint pages without transmitting the documents themselves to the AI.
  while (
    next < ids.length &&
    next - start < limit &&
    Date.now() - started < 12000
  ) {
    access.check();
    const docId = ids[next++];
    try {
      const observed = await withPage(access, docId, (store, title) => ({
        revision: revisionOf(store.spaceDoc),
        title: title.slice(0, 500),
        updatedAt: access.docs.list.doc$(docId).value?.updatedAt$.value,
      }));
      entries.push({ docId, revision: observed.revision });
      if (args.checkpoint && prior.get(docId) !== observed.revision)
        results.push({
          ...location(access, docId),
          ...observed,
          change: prior.has(docId) ? 'changed' : 'newlyObserved',
        });
    } catch (error) {
      // A failed load, lost access, or trashed page is not evidence that a
      // previously observed page was deleted. Never echo its old ID/title.
      if (error instanceof McpError && error.code === 'ACCESS_EXPIRED')
        throw error;
      access.check();
    }
  }

  // Opening later documents may have yielded to an earlier revocation.
  // Recheck every checkpoint entry (including unchanged ones) before output.
  await verifyRead(
    access,
    entries.map(entry => entry.docId)
  );
  return {
    workspaceId,
    checkpoint: { workspaceId, entries },
    results,
    scanned: next - start,
    nextOffset: next < ids.length ? next : null,
    hasMore: next < ids.length,
  };
}
