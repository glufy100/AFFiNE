import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';
import { type Transaction, UndoManager } from 'yjs';

import {
  type Access,
  assertVisible,
  type Call,
  checkRevision,
  McpError,
  withPage,
} from './access';
import { batchBlocks } from './blocks';
import { batchCanvas } from './canvas';
import { revisionOf } from './revision';
import type { SessionLog } from './session';
import { applyBatch, validateLink } from './sheet-batch';

type Request = Call<'batch_documents'>;
type Batch = Request['args']['batches'][number];
type Target = { docId: string; operationIds: string[] };
type Page = Target & { store: Store; revision: string };
type Change = Page & {
  manager: UndoManager;
  dispose: () => void;
  superseded: boolean;
  invalidate?: () => void;
};

function failure(error: unknown, details: Record<string, unknown>) {
  return error instanceof McpError
    ? new McpError(error.message, error.code, { ...error.details, ...details })
    : new McpError('Cannot prepare this batch.', 'BATCH_FAILED', details);
}

function required<T>(value: T | undefined) {
  if (value === undefined)
    throw new McpError('Incomplete batch plan.', 'BATCH_FAILED');
  return value;
}

function plan({ batches, sources = [], preview }: Request['args']) {
  const groups = new Map<string, Batch[]>(),
    ids = new Set<string>();
  const linked = new Set<string>();
  const destinations = new Map<string, string[]>();
  for (const batch of batches) {
    const { docId, operationId, tool } = batch;
    const group = groups.get(docId) ?? [];
    if (ids.has(operationId) || group.some(b => b.tool === tool))
      throw new McpError(
        'Use unique operation IDs and one batch per tool per page.',
        'DUPLICATE_TARGET',
        { docId, operationId }
      );
    if (preview === false && !batch.expectedRevision)
      throw new McpError(
        'Preview and supply each expectedRevision.',
        'REVISION_REQUIRED',
        { docId, operationId }
      );
    ids.add(operationId);
    group.push(batch);
    groups.set(docId, group);
    if (tool === 'batch_spreadsheet')
      for (const op of batch.operations)
        if (op.kind === 'link') {
          linked.add(op.sourceDocId);
          const ranges = destinations.get(docId) ?? [];
          ranges.push(op.range);
          destinations.set(docId, ranges);
        }
  }
  // Pin read-only dependencies too. A source also being edited is already
  // protected by that target's expectedRevision.
  const expected = new Map(sources.map(s => [s.docId, s.revision]));
  if (
    expected.size !== sources.length ||
    sources.some(s => !linked.has(s.docId) || groups.has(s.docId))
  )
    throw new McpError(
      'Only include the sources from this preview.',
      'INVALID_ARGUMENT'
    );
  for (const docId of linked) {
    if (groups.has(docId)) continue;
    if (preview === false && !expected.has(docId))
      throw new McpError(
        'Supply the linked source revisions from preview.',
        'REVISION_REQUIRED',
        { docId }
      );
    groups.set(docId, []);
  }
  if (groups.size > 8)
    throw new McpError(
      'Limit to eight pages including sources.',
      'BATCH_LIMIT'
    );
  const targets = Array.from(groups, ([docId, group]) => ({
    docId,
    operationIds: group.map(b => b.operationId),
  }));
  return { groups, targets, expected, destinations };
}

// Keep native document leases alive while loading the rest. No await occurs
// between final verification and the last write (or compensation).
async function withPages<T>(
  access: Access,
  targets: Target[],
  run: (pages: Map<string, Page>) => T
) {
  const pages = new Map<string, Page>();
  async function open(index: number): Promise<T> {
    const target = targets[index];
    if (!target) return run(pages);
    const { docId, operationIds } = target;
    let loaded = false;
    try {
      return await withPage(
        { ...access, capture: undefined },
        docId,
        store => {
          loaded = true;
          pages.set(docId, {
            docId,
            operationIds,
            store,
            revision: revisionOf(store.spaceDoc),
          });
          return open(index + 1);
        },
        operationIds.length > 0
      );
    } catch (error) {
      if (loaded) throw error;
      throw failure(error, { docId, operationIds });
    }
  }
  return open(0);
}

function verify(access: Access, page: Page) {
  const { docId, operationIds, store, revision } = page;
  const write = operationIds.length > 0;
  try {
    assertVisible(access, docId);
    access.check(write);
    if (!access.guard.can$('Doc_Read', docId).value)
      throw new McpError('Document unavailable.', 'DOCUMENT_UNAVAILABLE');
    if (
      write &&
      (store.readonly || !access.guard.can$('Doc_Update', docId).value)
    )
      throw new McpError('Document is read-only.', 'DOCUMENT_READ_ONLY');
    checkRevision(store, revision);
  } catch (error) {
    throw failure(error, { docId, operationIds });
  }
}

function execute(
  pages: Map<string, Page>,
  destinations: Map<string, string[]>,
  batch: Batch,
  preview: boolean
) {
  const { docId, operationId, tool, expectedRevision } = batch;
  const { store } = required(pages.get(docId));
  const base = { docId, preview, expectedRevision };
  try {
    checkRevision(store, expectedRevision);
    switch (tool) {
      case 'batch_blocks':
        return batchBlocks(store, { ...base, operations: batch.operations });
      case 'batch_canvas':
        return batchCanvas(store, { ...base, operations: batch.operations });
      case 'batch_spreadsheet': {
        const operations = batch.operations.map(op =>
          op.kind === 'link'
            ? validateLink(
                required(pages.get(op.sourceDocId)).store,
                docId,
                op,
                destinations.get(op.sourceDocId)
              )
            : op
        );
        return applyBatch(store, { ...base, operations });
      }
    }
  } catch (error) {
    throw failure(error, { docId, operationId, tool });
  }
}

// Yjs commits even when a transaction throws. Track exactly this transaction,
// never a second edit triggered by an observer, even with the same client ID.
function capture(
  access: Access,
  page: Page,
  group: Batch[],
  changes: Change[],
  run: () => void
) {
  const { store, docId } = page;
  const doc = store.spaceDoc;
  const scope = [
    store.doc.yBlocks,
    ...(group.some(b => b.tool === 'batch_spreadsheet')
      ? [spreadsheetMap(doc)]
      : []),
  ];
  let own: Transaction | undefined;
  const { release } = access.docs.open(docId);
  const manager = new UndoManager(scope, {
    trackedOrigins: new Set([doc.clientID]),
    captureTransaction: transaction => transaction === own,
  });
  const changed = (
    _bytes: Uint8Array,
    _origin: unknown,
    _doc: unknown,
    tr: Transaction
  ) => {
    if (tr !== own) {
      change.superseded = true;
      change.invalidate?.();
    }
  };
  const change: Change = {
    ...page,
    manager,
    superseded: false,
    dispose() {
      doc.off('update', changed);
      manager.destroy();
      release();
    },
  };
  changes.push(change);
  doc.on('update', changed);
  store.captureSync();
  try {
    doc.transact(tr => {
      own = tr;
      run();
    }, doc.clientID);
  } finally {
    own = undefined;
    change.revision = revisionOf(doc);
    store.captureSync();
  }
  if (
    change.superseded ||
    (change.revision !== page.revision && !manager.canUndo())
  )
    throw new McpError('Unexpected concurrent update.', 'REVISION_CONFLICT', {
      docId,
    });
}

function verifyChange(access: Access, change: Change) {
  const reason = change.store.checkMutation?.({ kind: 'history' });
  if (reason)
    throw new McpError(reason, 'CELL_LOCKED', { docId: change.docId });
  verify(access, change);
  if (change.superseded || !change.manager.canUndo())
    throw new McpError('Page changed since this batch.', 'REVISION_CONFLICT', {
      docId: change.docId,
    });
}

function revert(access: Access, change: Change) {
  verifyChange(access, change);
  if (!change.manager.undo()) throw new McpError('Undo unavailable.');
}

function report(page: Page, status: string) {
  return {
    docId: page.docId,
    operationIds: page.operationIds,
    revision: revisionOf(page.store.spaceDoc),
    status,
  };
}

function compensate(
  access: Access,
  pages: Page[],
  changes: Change[],
  error: unknown,
  operationId: string
) {
  const results = pages.map(({ docId, operationIds }) => ({
    docId,
    operationIds,
    status: 'unchanged',
  }));
  // The change list is the attempted prefix of the prepared pages.
  for (let i = changes.length - 1; i >= 0; i--) {
    const change = changes[i];
    if (!change.manager.canUndo() && change.revision === pages[i].revision)
      continue;
    try {
      revert(access, change);
      results[i].status = 'rolled_back';
    } catch {
      results[i].status = 'recovery_required';
    }
  }
  const partial = results.some(r => r.status === 'recovery_required');
  return new McpError(
    partial
      ? 'Some edits may remain. Inspect affected pages before retrying.'
      : 'Batch stopped. Read fresh revisions before retrying.',
    partial ? 'PARTIAL_COMMIT' : 'BATCH_ROLLED_BACK',
    {
      operationId,
      cause: error instanceof McpError ? error.code : 'WRITE_FAILED',
      pages: results,
    }
  );
}

async function undoGroup(access: Access, changeId: string, changes: Change[]) {
  const grants = access.grants?.();
  if (!grants?.create || !grants.edit || !grants.delete)
    throw new McpError('Undo requires all write permissions.', 'FORBIDDEN');
  return withPages(access, changes, pages => {
    if (!access.session?.group(changes[0].docId, changeId))
      throw new McpError('Change expired.', 'REVISION_CONFLICT');
    for (const change of changes) {
      if (pages.get(change.docId)?.store.spaceDoc !== change.store.spaceDoc)
        throw new McpError('Document reloaded.', 'REVISION_CONFLICT', {
          docId: change.docId,
        });
      verifyChange(access, change);
    }
    // Undo emits Yjs updates too. Keep every manager alive until the loop ends.
    for (const change of changes) change.invalidate = undefined;
    const results = changes.map(change => report(change, 'unchanged'));
    try {
      for (let i = changes.length - 1; i >= 0; i--) {
        results[i].status = 'recovery_required';
        revert(access, changes[i]);
        results[i] = report(changes[i], 'undone');
      }
      return { undone: changeId, pages: results };
    } catch {
      throw new McpError(
        'Undo stopped. Inspect remaining pages before recovering.',
        'PARTIAL_UNDO',
        { pages: results }
      );
    } finally {
      access.session?.expire(changeId);
    }
  });
}

function remember(session: SessionLog, call: Request, changes: Change[]) {
  const undoDocId = changes[0].docId;
  const changeId = session.rememberGroup(call, undoDocId, {
    undo: (current, id) => undoGroup(current, id, changes),
    dispose: () => changes.forEach(change => change.dispose()),
  });
  for (const change of changes)
    change.invalidate = () => session.expire(changeId);
  return { changeId, undoDocId };
}

export async function batchDocuments(access: Access, call: Request) {
  const { groups, targets, expected, destinations } = plan(call.args);
  const preview = call.args.preview !== false;

  return withPages(access, targets, pages => {
    const writes: Page[] = [],
      sources = [];
    for (const page of pages.values()) {
      verify(access, page);
      if (page.operationIds.length) {
        if (!preview) {
          const reason = page.store.checkMutation?.({ kind: 'history' });
          if (reason)
            throw new McpError(reason, 'CELL_LOCKED', { docId: page.docId });
        }
        writes.push(page);
      } else {
        verify(access, {
          ...page,
          revision: expected.get(page.docId) ?? page.revision,
        });
        sources.push({ docId: page.docId, revision: page.revision });
      }
    }
    const results = call.args.batches.map(batch => ({
      operationId: batch.operationId,
      docId: batch.docId,
      tool: batch.tool,
      result: execute(pages, destinations, batch, true),
    }));
    if (JSON.stringify(results).length > 2_500_000)
      throw new McpError(
        'Split this batch into smaller requests.',
        'BATCH_LIMIT'
      );
    if (preview)
      return {
        preview,
        sources,
        results,
        pages: writes.map(p => report(p, 'prepared')),
      };

    const session = access.session;
    if (!session)
      throw new McpError('An active session is required.', 'SESSION_CLOSED');
    const changes: Change[] = [];
    let retained = false;
    let operationId = '';
    try {
      for (const page of writes) {
        const group = required(groups.get(page.docId));
        operationId = group[0].operationId;
        verify(access, page);
        const policy = page.store.checkMutation?.({ kind: 'history' });
        if (policy)
          throw new McpError(policy, 'CELL_LOCKED', { docId: page.docId });
        // Earlier pages can trigger synchronous observers on the source.
        for (const batch of group) {
          if (batch.tool !== 'batch_spreadsheet') continue;
          for (const op of batch.operations) {
            if (op.kind === 'link')
              verify(access, required(pages.get(op.sourceDocId)));
          }
        }
        capture(access, page, group, changes, () => {
          for (const batch of group) {
            operationId = batch.operationId;
            required(results.find(r => r.operationId === operationId)).result =
              execute(pages, destinations, batch, false);
          }
        });
        const current = changes[changes.length - 1];
        pages.set(page.docId, current);
        // Inner Yjs transactions report the old revision until the outer
        // transaction publishes its update.
        for (const entry of results)
          if (entry.docId === page.docId && 'revision' in entry.result)
            entry.result.revision = current.revision;
      }
      for (const page of pages.values()) verify(access, page);
      if (changes.some(change => change.superseded))
        throw new McpError('Page changed.', 'REVISION_CONFLICT');
      const changed = changes.filter(c => c.manager.canUndo());
      const status = writes.map(page =>
        report(
          page,
          changed.some(c => c.docId === page.docId) ? 'applied' : 'unchanged'
        )
      );
      const undo = changed.length ? remember(session, call, changed) : {};
      retained = true;
      return { preview, sources, results, pages: status, ...undo };
    } catch (error) {
      throw compensate(access, writes, changes, error, operationId);
    } finally {
      for (const change of changes)
        if (!retained || !change.manager.canUndo()) change.dispose();
    }
  });
}
