import {
  address,
  calculateSheet,
  coordinates,
  hasSpreadsheetCells,
} from '@affine/core/components/spreadsheet/model';
import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import type { LocalMcpCall } from '@affine/electron-api';
import { type BlockModel, type Store, Text } from '@blocksuite/affine/store';

export type Access = {
  docs: DocsService;
  guard: GuardService;
  check: (write?: boolean) => void;
};

export class McpError extends Error {}

function assertVisible(access: Access, id: string) {
  access.check();
  if (!access.docs.list.nonTrashDocsIds$.value.includes(id))
    throw new McpError('Document unavailable.');
}

async function withPage<T>(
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
    return run(doc.blockSuiteDoc, doc.title$.value);
  } finally {
    stop();
    release();
  }
}

// Only traverse blocks in this page. Never follow synced links or open
// attachments and embedded pages using the source document's permissions.
function pageText(store: Store) {
  const stack: BlockModel[] = [...(store.root?.children ?? [])].reverse();
  const lines: string[] = [];
  const seen = new Set<string>();
  while (stack.length) {
    const block = stack.pop();
    if (!block) break;
    if (seen.has(block.id)) continue;
    seen.add(block.id);
    const text = block.text?.toString();
    if (text) lines.push(text);
    for (let i = block.children.length - 1; i >= 0; i--)
      stack.push(block.children[i]);
  }
  return lines.join('\n');
}

function readRange(store: Store, range: string) {
  const [from, to = from] = range.toUpperCase().split(':');
  const start = coordinates(from);
  const end = coordinates(to);
  if (
    !start ||
    !end ||
    start.row > end.row ||
    start.column > end.column ||
    (end.row - start.row + 1) * (end.column - start.column + 1) > 200
  )
    throw new McpError('Use a range of up to 200 cells, e.g. A1:C10.');
  if (!hasSpreadsheetCells(store))
    throw new McpError('No spreadsheet on this page.');
  const sheet = spreadsheetMap(store.spaceDoc);
  const calculate = calculateSheet(sheet);
  const cells = [];
  for (let row = start.row; row <= end.row; row++) {
    for (let col = start.column; col <= end.column; col++) {
      const cell = address(row, col);
      const raw = sheet.get(cell) ?? '';
      const value = calculate(cell);
      cells.push({
        cell,
        raw: raw.slice(0, 1000),
        value: value.slice(0, 1000),
        truncated: raw.length > 1000 || value.length > 1000,
      });
    }
  }
  return { cells };
}

async function list(access: Access, offset = 0, query?: string) {
  const { docs, guard } = access;
  const ids = docs.list.nonTrashDocsIds$.value;
  const batch = ids.slice(offset, offset + (query ? 10 : 30));
  const results = [];
  for (const docId of batch) {
    access.check();
    try {
      if (!query) {
        if (!(await guard.can('Doc_Read', docId))) continue;
        assertVisible(access, docId);
        results.push({
          docId,
          title: docs.list.doc$(docId).value?.title$.value.slice(0, 500) ?? '',
        });
      } else {
        const match = await withPage(access, docId, (store, title) => {
          const text = title + '\n' + pageText(store);
          const index = text.toLowerCase().indexOf(query.toLowerCase());
          if (index >= 0)
            return {
              docId,
              title: title.slice(0, 500),
              snippet: text.slice(
                Math.max(index - 90, 0),
                index + query.length + 100
              ),
            };
          return;
        });
        if (match) results.push(match);
      }
    } catch (error) {
      if (!(error instanceof McpError)) throw error;
      access.check();
    }
  }
  const next = offset + batch.length;
  return { results, nextOffset: next < ids.length ? next : null };
}

export async function executeTool(access: Access, call: LocalMcpCall) {
  const { docs, guard } = access;
  access.check();
  switch (call.name) {
    case 'list_documents':
      return list(access, call.args.offset);
    case 'doc_search':
      return list(access, call.args.offset, call.args.query);
    case 'read_document': {
      const { docId, offset = 0 } = call.args;
      return withPage(access, docId, (store, title) => {
        const body = pageText(store);
        const text = body.slice(offset, offset + 16000);
        const next = offset + text.length;
        return {
          docId,
          title,
          text,
          nextOffset: next < body.length ? next : null,
          hasSheet: hasSpreadsheetCells(store),
        };
      });
    }
    case 'read_spreadsheet': {
      const { docId, range } = call.args;
      return withPage(access, docId, store => readRange(store, range));
    }
    case 'create_document': {
      access.check(true);
      if (!(await guard.can('Workspace_CreateDoc')))
        throw new McpError('Cannot create a document here.');
      access.check(true);
      const { title, text } = call.args;
      const record = docs.createDoc({
        title,
        primaryMode: 'page',
        docProps: { paragraph: { text: new Text(text) } },
      });
      return { docId: record.id, title };
    }
    case 'append_to_document': {
      access.check(true);
      const { docId, text } = call.args;
      return withPage(
        access,
        docId,
        store => {
          const note = store.root?.children.find(
            n => n.flavour === 'affine:note'
          );
          if (!note) throw new McpError('No page note to append to.');
          store.captureSync();
          const blockId = store.addBlock(
            'affine:paragraph',
            { text: new Text(text) },
            note
          );
          store.captureSync();
          return { docId, blockId };
        },
        true
      );
    }
  }
}
