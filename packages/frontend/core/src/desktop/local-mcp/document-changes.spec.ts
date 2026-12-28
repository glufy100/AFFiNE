import { expect, it, vi } from 'vitest';
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs';

import type { Access } from './access';
import { listDocumentChanges } from './document-changes';

function fixture() {
  const docs = {
    a: new Doc(),
    b: new Doc(),
    c: new Doc(),
  };
  const ids = { value: ['a', 'b', 'c'] };
  const denied = new Set<string>(['c']);
  const open = vi.fn((id: keyof typeof docs) => ({
    release: vi.fn(),
    doc: {
      blockSuiteDoc: { id, spaceDoc: docs[id] },
      title$: { value: id },
      addPriorityLoad: () => vi.fn(),
      waitForSyncReady: async () => {},
    },
  }));
  const can = vi.fn(async (_permission: string, id: string) => !denied.has(id));
  const access = {
    services: { workspaceId: 'w' },
    docs: {
      list: {
        nonTrashDocsIds$: ids,
        doc$: () => ({ value: { updatedAt$: { value: 1 } } }),
      },
      open,
    },
    guard: {
      can,
      can$: (_: string, id: string) => ({ value: !denied.has(id) }),
    },
    check: vi.fn(),
  } as unknown as Access;
  return { docs, access, denied, ids, open, can };
}

it('detects ordinary edits, deletions and synchronized changes without exporting page contents', async () => {
  const { docs, access, open } = fixture();
  docs.a.getMap('body').set('text', 'private body');
  const baseline = await listDocumentChanges(access, {});
  expect(baseline.results).toEqual([]);
  expect(baseline.checkpoint.entries.map(v => v.docId)).toEqual(['a', 'b']);
  expect(open).not.toHaveBeenCalledWith('c');
  docs.a.getMap('body').delete('text');
  const peer = new Doc();
  peer.getMap('body').set('text', 'private sync change');
  applyUpdate(docs.b, encodeStateAsUpdate(peer));
  const changed = await listDocumentChanges(access, {
    checkpoint: baseline.checkpoint,
  });
  expect(changed.results.map(r => [r.docId, r.change])).toEqual([
    ['a', 'changed'],
    ['b', 'changed'],
  ]);
  expect(JSON.stringify(changed)).not.toContain('private');
  expect(
    (await listDocumentChanges(access, { checkpoint: changed.checkpoint }))
      .results
  ).toEqual([]);
  for (const doc of [...Object.values(docs), peer]) doc.destroy();
});

it('bounds scans, ignores unreadable and trashed pages, and rejects foreign checkpoints', async () => {
  const { access, docs, denied, ids } = fixture();
  const first = await listDocumentChanges(access, { limit: 1 });
  expect(first.nextOffset).toBe(1);
  const rest = await listDocumentChanges(access, { offset: first.nextOffset! });
  const baseline = {
    workspaceId: 'w',
    entries: [...first.checkpoint.entries, ...rest.checkpoint.entries],
  };
  denied.add('a');
  ids.value = ['a', 'c'];
  denied.delete('c');
  const changed = await listDocumentChanges(access, { checkpoint: baseline });
  expect(changed.results.map(r => [r.docId, r.change])).toEqual([
    ['c', 'newlyObserved'],
  ]);
  expect(changed.checkpoint.entries.map(r => r.docId)).toEqual(['c']);
  await expect(
    listDocumentChanges(access, {
      checkpoint: { ...baseline, workspaceId: 'foreign' },
    })
  ).rejects.toMatchObject({ code: 'WORKSPACE_MISMATCH' });
  for (const doc of Object.values(docs)) doc.destroy();
});

it('does not return an earlier page if permission is revoked during the scan', async () => {
  const { access, docs, denied, can } = fixture();
  can.mockImplementation(async (_, id) => {
    if (id === 'b') denied.add('a');
    return !denied.has(id);
  });
  await expect(listDocumentChanges(access, {})).rejects.toMatchObject({
    code: 'DOCUMENT_UNAVAILABLE',
  });
  for (const doc of Object.values(docs)) doc.destroy();
});
