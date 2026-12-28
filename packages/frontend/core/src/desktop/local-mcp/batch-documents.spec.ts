import { publish } from '@affine/core/components/spreadsheet/live-values';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';
import { afterEach, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import type { Access, Args } from './access';
import { auditDocument } from './audit';
import { batchBlocks, editNote } from './blocks';
import { executeTool } from './documents';
import { revisionOf } from './revision';
import { SessionLog } from './session';
import { checkReferences } from './workspace-audit';

// Keep native widgets out of these tests. The three batch engines and the
// transaction, revision and undo machinery use real Yjs documents.
vi.mock('./sheet-operations', () => ({}));
vi.mock('./charts', () => ({
  listCharts: () => ({ results: [], nextOffset: null }),
}));
vi.mock('./data', () => ({}));
vi.mock('./files', () => ({}));
vi.mock('@blocksuite/affine/gfx/connector', () => ({}));

type Batch = Args<'batch_documents'>['batches'][number];
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function page(id: string) {
  const spaceDoc = new Doc();
  const blocks = spaceDoc.getMap<string>('blocks');
  blocks.set('line', 'old');
  const text = {
    toString: () => blocks.get('line')!,
    get length() {
      return this.toString().length;
    },
    replace(start: number, count: number, value: string) {
      const current = this.toString();
      blocks.set(
        'line',
        current.slice(0, start) + value + current.slice(start + count)
      );
    },
  };
  const surface = {
    elementModels: [],
    getElementById: vi.fn(),
    addElement: vi.fn(() => {
      blocks.set('shape', 'rect');
      return 'shape';
    }),
  };
  const store = {
    id,
    spaceDoc,
    doc: { yBlocks: blocks },
    captureSync: vi.fn(),
    checkMutation: vi.fn(),
    readonly: false,
    getBlocksByFlavour: () => [{ model: surface }],
    getModelById: (key: string) =>
      key === 'line'
        ? {
            id: key,
            text,
            flavour: 'affine:paragraph',
            props: {},
            parent: { id: 'note', props: {}, flavour: 'affine:note' },
          }
        : undefined,
  };
  return {
    blocks,
    spaceDoc,
    surface,
    doc: {
      blockSuiteDoc: store,
      title$: { value: id },
      addPriorityLoad: () => vi.fn(),
      waitForSyncReady: async () => {},
    },
  };
}

function fixture() {
  const pages = new Map(['A', 'B', 'C'].map(id => [id, page(id)]));
  const a = pages.get('A')!,
    b = pages.get('B')!,
    c = pages.get('C')!;
  const session = new SessionLog();
  const denied = new Set<string>();
  const grants = { create: true, edit: true, delete: true };
  const can = (permission: string, id: string) => !denied.has(permission + id);
  const release = vi.fn();
  const open = vi.fn((id: string) => ({ doc: pages.get(id)!.doc, release }));
  const access = {
    session,
    grants: () => grants,
    check: vi.fn(),
    docs: {
      list: {
        nonTrashDocsIds$: { value: [...pages.keys()] },
        doc$: () => ({ value: undefined }),
      },
      open,
    },
    guard: {
      can: async (p: string, id: string) => can(p, id),
      can$: (p: string, id: string) => ({ value: can(p, id) }),
    },
  } as unknown as Access;
  cleanups.push(() => {
    session.close();
    for (const p of pages.values()) p.spaceDoc.destroy();
  });
  const run = (args: Args<'batch_documents'>) =>
    executeTool(access, { name: 'batch_documents', args });
  const batches: Batch[] = [
    {
      docId: 'A',
      operationId: 'note',
      tool: 'batch_blocks',
      operations: [{ blockId: 'line', expectedText: 'old', text: 'new' }],
    },
    {
      docId: 'A',
      operationId: 'cells',
      tool: 'batch_spreadsheet',
      operations: [
        { kind: 'cells', cells: [{ cell: 'A1', value: '42', expected: '' }] },
      ],
    },
    {
      docId: 'B',
      operationId: 'canvas',
      tool: 'batch_canvas',
      operations: [
        {
          kind: 'shape',
          key: 's',
          shape: 'rect',
          bounds: { x: 0, y: 0, width: 120, height: 60 },
        },
      ],
    },
  ];
  const apply = () => run({ preview: false, batches });
  const undo = () =>
    executeTool(access, {
      name: 'undo_change',
      args: { docId: 'A', changeId: session.entries[0].changeId },
    });
  return {
    a,
    b,
    c,
    session,
    grants,
    open,
    release,
    access,
    denied,
    batches,
    run,
    apply,
    undo,
    revisions: () => {
      for (const batch of batches)
        batch.expectedRevision = revisionOf(pages.get(batch.docId)!.spaceDoc);
    },
  };
}

it('previews without state or history, commits three engines and undoes both pages together', async () => {
  const { a, b, session, batches, run, apply, undo, open, release } = fixture();
  const before = revisionOf(a.spaceDoc);
  const result = (await run({ batches })) as {
    pages: { docId: string; revision: string }[];
  };
  expect(result).toMatchObject({
    preview: true,
    pages: [
      { docId: 'A', revision: before, operationIds: ['note', 'cells'] },
      { docId: 'B' },
    ],
  });
  expect(a.spaceDoc.share.has(spreadsheetKey)).toBe(false);
  expect(revisionOf(a.spaceDoc)).toBe(before);
  expect(b.surface.addElement).not.toHaveBeenCalled();
  expect(session.entries).toHaveLength(0);
  for (const batch of batches)
    batch.expectedRevision = result.pages.find(
      p => p.docId === batch.docId
    )!.revision;
  const committed = await apply();
  expect(committed).toMatchObject({
    preview: false,
    results: [
      { operationId: 'note' },
      { result: { revision: revisionOf(a.spaceDoc) } },
      { result: { revision: revisionOf(b.spaceDoc) } },
    ],
    undoDocId: 'A',
    changeId: expect.any(String),
    pages: [{ status: 'applied' }, { status: 'applied' }],
  });
  expect(session.entries).toHaveLength(1);
  expect(a.blocks.get('line')).toBe('new');
  expect(spreadsheetMap(a.spaceDoc).get('A1')).toBe('42');
  expect(b.blocks.get('shape')).toBe('rect');
  await expect(undo()).resolves.toMatchObject({
    pages: [{ status: 'undone' }, { status: 'undone' }],
  });
  expect(a.blocks.get('line')).toBe('old');
  expect(spreadsheetMap(a.spaceDoc).size).toBe(0);
  expect(b.blocks.has('shape')).toBe(false);
  expect(session.entries[0].undoable).toBe(false);
  expect(open.mock.calls.length).toBe(release.mock.calls.length);
});

it('rejects invalid batches, stale or absent revisions and denied pages before the first write', async () => {
  const { a, b, batches, apply, revisions, denied, session } = fixture();
  await expect(apply()).rejects.toMatchObject({ code: 'REVISION_REQUIRED' });
  revisions();
  b.blocks.set('external', 'user');
  await expect(apply()).rejects.toMatchObject({
    code: 'REVISION_CONFLICT',
    details: { operationId: 'canvas' },
  });
  revisions();
  denied.add('Doc_UpdateB');
  await expect(apply()).rejects.toMatchObject({
    code: 'DOCUMENT_READ_ONLY',
    details: { docId: 'B' },
  });
  denied.clear();
  batches[2] = {
    ...batches[2],
    tool: 'batch_blocks',
    operations: [{ blockId: 'line', expectedText: 'obsolete', text: 'oops' }],
  };
  await expect(apply()).rejects.toMatchObject({ code: 'TEXT_CONFLICT' });
  expect(a.blocks.get('line')).toBe('old');
  expect(a.spaceDoc.share.has(spreadsheetKey)).toBe(false);
  expect(session.entries).toHaveLength(0);
});

it('rechecks every revision and permission before global undo', async () => {
  const { a, b, grants, revisions, apply, undo, denied } = fixture();
  revisions();
  await apply();
  grants.delete = false;
  await expect(undo()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  grants.delete = true;
  denied.add('Doc_UpdateB');
  await expect(undo()).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
  denied.clear();
  a.blocks.set('line', 'user');
  await expect(undo()).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  expect(a.blocks.get('line')).toBe('user');
  expect(b.blocks.get('shape')).toBe('rect');
});

it.each([false, true])(
  'compensates a throw after a write and protects concurrent edits (%s)',
  async concurrent => {
    const { a, b, apply, revisions, session } = fixture();
    revisions();
    b.surface.addElement.mockImplementationOnce(() => {
      b.blocks.set('shape', 'unfinished');
      if (concurrent) a.blocks.set('line', 'user');
      throw new Error('injected');
    });
    await expect(apply()).rejects.toMatchObject({
      code: concurrent ? 'PARTIAL_COMMIT' : 'BATCH_ROLLED_BACK',
      details: {
        operationId: 'canvas',
        pages: [
          {
            docId: 'A',
            status: concurrent ? 'recovery_required' : 'rolled_back',
          },
          { docId: 'B', status: 'rolled_back' },
        ],
      },
    });
    expect(b.blocks.has('shape')).toBe(false);
    expect(a.blocks.get('line')).toBe(concurrent ? 'user' : 'old');
    expect(session.entries).toHaveLength(0);
    if (!concurrent) {
      await expect(apply()).rejects.toMatchObject({
        code: 'REVISION_CONFLICT',
      });
      revisions();
      await expect(apply()).resolves.toMatchObject({ preview: false });
    }
  }
);

it('pins linked sources, rejects changed sources and never opens a denied source', async () => {
  const { a, c, denied, open, run } = fixture();
  const batches: Batch[] = [
    {
      docId: 'A',
      operationId: 'link',
      tool: 'batch_spreadsheet',
      operations: [
        { kind: 'link', range: 'A1', sourceDocId: 'C', sourceRange: 'B1' },
      ],
    },
  ];
  denied.add('Doc_ReadC');
  await expect(run({ batches })).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  expect(open).not.toHaveBeenCalledWith('C');
  denied.clear();
  const sources = [{ docId: 'C', revision: revisionOf(c.spaceDoc) }];
  await expect(run({ batches })).resolves.toMatchObject({ sources });
  expect(c.spaceDoc.share.has(spreadsheetKey)).toBe(false);
  batches[0].expectedRevision = revisionOf(a.spaceDoc);
  await expect(run({ preview: false, batches })).rejects.toMatchObject({
    code: 'REVISION_REQUIRED',
  });
  c.blocks.set('line', 'user');
  await expect(run({ preview: false, batches, sources })).rejects.toMatchObject(
    { code: 'REVISION_CONFLICT' }
  );
  expect(a.spaceDoc.share.has(spreadsheetKey)).toBe(false);
});

it('distinguishes unreadable pages from verified missing blocks without revealing the target', async () => {
  const { access, denied, open } = fixture();
  denied.add('Doc_ReadB');
  const findings = await checkReferences(access, [
    { blockId: 'mention1', target: 'B' },
    { blockId: 'mention2', target: 'A', blocks: ['absent'] },
    { blockId: 'mention3', target: 'not-in-workspace' },
  ]);
  expect(findings.map(f => f.code)).toEqual([
    'SOURCE_INACCESSIBLE',
    'BROKEN_REFERENCE',
    'SOURCE_INACCESSIBLE',
  ]);
  expect(JSON.stringify(findings)).not.toContain('not-in-workspace');
  expect(open).toHaveBeenCalledTimes(1);
});

it('stops a global undo on a concurrent edit from a page observer', async () => {
  const { a, b, revisions, apply, undo, session } = fixture();
  revisions();
  await apply();
  b.spaceDoc.once('update', () => a.blocks.set('line', 'user'));
  await expect(undo()).rejects.toMatchObject({
    code: 'PARTIAL_UNDO',
    details: { pages: [{ status: 'recovery_required' }, { status: 'undone' }] },
  });
  expect(a.blocks.get('line')).toBe('user');
  expect(b.blocks.has('shape')).toBe(false);
  expect(session.entries[0].undoable).toBe(false);
});

it('stops on permission loss between pages and restores only permitted writes', async () => {
  const { a, b, denied, revisions, apply } = fixture();
  revisions();
  a.spaceDoc.once('update', () => denied.add('Doc_UpdateB'));
  await expect(apply()).rejects.toMatchObject({
    code: 'BATCH_ROLLED_BACK',
    details: {
      cause: 'DOCUMENT_READ_ONLY',
      pages: [{ status: 'rolled_back' }, { status: 'unchanged' }],
    },
  });
  expect(a.blocks.get('line')).toBe('old');
  expect(b.surface.addElement).not.toHaveBeenCalled();
});

it('rejects a proposed chain of linked sources before materializing any sheet', async () => {
  const { a, b, run } = fixture();
  const batches: Batch[] = ['A', 'B'].map((docId, i) => ({
    docId,
    operationId: docId,
    tool: 'batch_spreadsheet',
    operations: [
      {
        kind: 'link',
        range: 'A1',
        sourceRange: 'A1',
        sourceDocId: i ? 'A' : 'B',
      },
    ],
  }));
  await expect(run({ batches })).rejects.toThrow('original range');
  expect(a.spaceDoc.share.has(spreadsheetKey)).toBe(false);
  expect(b.spaceDoc.share.has(spreadsheetKey)).toBe(false);
});

it('reports unreadable pages separately from broken spreadsheet links', () => {
  const { a } = fixture();
  const map = spreadsheetMap(a.spaceDoc);
  publish(map, {
    cells: new Map(),
    sources: new Map(),
    issues: ['broken', 'unreadable'],
    inaccessibleIssues: new Set([1]),
  });
  const audit = auditDocument(a.doc.blockSuiteDoc as unknown as Store);
  expect(audit.findings.map(f => f.code)).toEqual([
    'BROKEN_LINK',
    'SOURCE_INACCESSIBLE',
  ]);
  publish(map, undefined);
});

it('preflights protected todo edits before text patch or batch planning', () => {
  const { a } = fixture();
  const mockStore = a.doc.blockSuiteDoc;
  const current = mockStore.getModelById('line');
  if (!current) throw new Error('Missing row');
  vi.spyOn(mockStore, 'getModelById').mockReturnValue({
    ...current,
    flavour: 'affine:list',
    props: { type: 'todo' },
  });
  mockStore.checkMutation.mockImplementation(
    (operation: { properties?: string[] }) =>
      operation.properties?.some(p => p === 'checked' || p === 'type')
        ? 'Source of truth protects checked'
        : undefined
  );
  const store = mockStore as unknown as Store;
  expect(() =>
    editNote(store, {
      name: 'edit_block',
      args: {
        docId: 'A',
        blockId: 'line',
        expectedText: 'old',
        text: 'new',
        checked: true,
      },
    })
  ).toThrow('Source of truth');
  expect(a.blocks.get('line')).toBe('old');
  expect(() =>
    batchBlocks(store, {
      docId: 'A',
      operations: [
        {
          blockId: 'line',
          expectedText: 'old',
          text: 'new',
          format: { kind: 'bulleted' },
        },
      ],
    })
  ).toThrow('Source of truth');
  expect(a.blocks.get('line')).toBe('old');
});

it('preflights protected native paragraph edits and formatting before touching text', () => {
  const { a } = fixture();
  const mockStore = a.doc.blockSuiteDoc;
  mockStore.checkMutation.mockImplementation(
    (operation: { properties?: string[] }) =>
      operation.properties?.includes('text')
        ? 'Exclusive linked owner protects text'
        : undefined
  );
  const store = mockStore as unknown as Store;
  expect(() =>
    editNote(store, {
      name: 'edit_block',
      args: { docId: 'A', blockId: 'line', expectedText: 'old', text: 'new' },
    })
  ).toThrow('Exclusive linked owner');
  expect(() =>
    batchBlocks(store, {
      docId: 'A',
      operations: [{ blockId: 'line', expectedText: 'old', text: 'new' }],
    })
  ).toThrow('Exclusive linked owner');
  expect(() =>
    editNote(store, {
      name: 'format_block',
      args: { docId: 'A', blockId: 'line', expectedText: 'old', bold: true },
    })
  ).toThrow('Exclusive linked owner');
  expect(a.blocks.get('line')).toBe('old');
});
