import type { Store } from '@blocksuite/affine/store';
import { afterEach, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { type Access, type Args, withPage } from './access';
import { canvasTool } from './canvas';
import {
  alignBoxes,
  distributeBoxes,
  inspectLayout,
  resolveOverlaps,
} from './layout';
import { revisionOf } from './revision';
import { SessionLog } from './session';

vi.mock('@blocksuite/affine/gfx/connector', () => ({}));

const box = (x: number, y: number, width = 40, height = 20) => ({
  x,
  y,
  width,
  height,
});
it('aligns and distributes unequal boxes in either direction without changing the source', () => {
  const boxes = new Map([
    ['a', box(0, 0)],
    ['b', box(20, 30, 20, 10)],
    ['c', box(200, 100)],
    ['fixed', box(-200, -200)],
  ]);
  const ids = ['a', 'c', 'b'];
  expect(alignBoxes(boxes, ids, 'right').get('b')?.x).toBe(220);
  expect(alignBoxes(boxes, ids, 'centerY').get('b')?.y).toBe(55);
  expect(distributeBoxes(boxes, ids, true).get('b')?.x).toBe(110);
  expect(distributeBoxes(boxes, ids, false).get('b')?.y).toBe(55);
  expect(distributeBoxes(boxes, ids, true, 30).get('c')?.x).toBe(120);
  expect(boxes.get('b')).toEqual(box(20, 30, 20, 10));
});

it('sweeps past fixed obstacles and leaves unrelated shapes in place', () => {
  const boxes = new Map([
    ['a', box(1, 0)],
    ['b', box(3, 0)],
    ['locked', box(0, 0)],
    ['group', box(55, 0)],
    ['other', box(0, 90)],
  ]);
  const next = resolveOverlaps(boxes, ['a', 'b'], true, 16);
  expect(inspectLayout(next, []).overlaps).toBe(0);
  expect(next.get('a')?.x).toBe(111);
  expect(next.get('b')?.x).toBe(167);
  for (const id of ['locked', 'group', 'other'])
    expect(next.get(id)).toBe(boxes.get(id));
});

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const stop of cleanup.splice(0)) stop();
});
function fixture() {
  const session = new SessionLog();
  const spaceDoc = new Doc();
  const yBlocks = spaceDoc.getMap<string>('blocks');
  const elements = ['a', 'b', 'locked', 'child'].map((id, index) => {
    const x = 3 + index * 100,
      y = 5;
    yBlocks.set(id, JSON.stringify([x, y, 40, 20]));
    return {
      type: 'shape',
      id,
      x,
      y,
      w: 40,
      h: 20,
      rotate: index ? 0 : 90,
      // Supply the native axis-aligned bounds of the rotated first shape.
      elementBound: index
        ? { x, y, w: 40, h: 20 }
        : { x: x + 10, y: y - 10, w: 20, h: 40 },
      isLocked: () => id === 'locked',
      group: id === 'child' ? { id: 'group' } : null,
    };
  });
  const updateElement = vi.fn((id: string, props: { xywh: string }) =>
    yBlocks.set(id, props.xywh)
  );
  const model = {
    elementModels: elements,
    getElementById: (id: string) => elements.find(e => e.id === id),
    updateElement,
  };
  const store = {
    id: 'D',
    doc: { yBlocks },
    spaceDoc,
    captureSync: vi.fn(),
    transact: (fn: () => void) => spaceDoc.transact(fn, spaceDoc.clientID),
    getBlocksByFlavour: () => [{ model }],
  } as unknown as Store;
  const doc = {
    blockSuiteDoc: store,
    title$: { value: 'Fixture' },
    addPriorityLoad: () => vi.fn(),
    waitForSyncReady: async () => {},
  };
  const access = {
    session,
    docs: {
      list: { nonTrashDocsIds$: { value: ['D'] } },
      open: () => ({ doc, release: vi.fn() }),
    },
    guard: { can: async () => true, can$: () => ({ value: true }) },
    check: vi.fn(),
  } as unknown as Access;
  cleanup.push(() => {
    session.close();
    spaceDoc.destroy();
  });
  const run = async (args: Args<'layout_canvas'>) => {
    const call = { name: 'layout_canvas' as const, args };
    const target: NonNullable<Access['target']> = {
      docId: 'D',
      expectedRevision: args.expectedRevision,
    };
    const result = await withPage(
      { ...access, target, capture: call },
      'D',
      s => canvasTool(s, call),
      true
    );
    return { ...result, changeId: target.changeId };
  };
  return { session, run, store, spaceDoc, yBlocks, updateElement };
}

it('previews precise rotated placement, applies exactly the selection and undoes it once', async () => {
  const { session, run, store, spaceDoc, yBlocks, updateElement } = fixture();
  const args = {
    docId: 'D',
    mode: 'grid' as const,
    elementIds: ['a', 'b'],
    gridStep: 20,
  };
  const revision = revisionOf(spaceDoc);
  const before = yBlocks.toJSON();
  const positions = [
    { id: 'a', bounds: box(10, 10) },
    { id: 'b', bounds: box(100, 0) },
  ];
  await expect(run(args)).resolves.toMatchObject({
    preview: true,
    positions,
    revision,
  });
  expect(updateElement).not.toHaveBeenCalled();
  expect(session.entries).toHaveLength(0);
  const result = await run({
    ...args,
    preview: false,
    expectedRevision: revision,
  });
  expect(result).toMatchObject({
    preview: false,
    positions,
    changeId: expect.any(String),
  });
  expect(updateElement).toHaveBeenCalledTimes(2);
  expect(yBlocks.get('a')).toBe('[10,10,40,20]');
  expect(yBlocks.get('b')).toBe('[100,0,40,20]');
  expect(session.entries).toHaveLength(1);
  session.undo(store, String(result.changeId));
  expect(yBlocks.toJSON()).toEqual(before);
});

it('does not move locked or grouped shapes, or write for an empty selection or inspection', async () => {
  const { run, updateElement, spaceDoc, session } = fixture();
  const revision = revisionOf(spaceDoc);
  const args = {
    docId: 'D',
    mode: 'resolve' as const,
    preview: false,
    expectedRevision: revision,
  };
  await expect(run(args)).rejects.toMatchObject({ code: 'SELECTION_REQUIRED' });
  for (const id of ['locked', 'child']) {
    await expect(run({ ...args, elementIds: ['a', id] })).rejects.toMatchObject(
      { code: 'ELEMENT_LOCKED' }
    );
  }
  await expect(run({ ...args, mode: 'inspect' })).resolves.toMatchObject({
    preview: true,
    movedIds: [],
  });
  await expect(run({ ...args, elementIds: ['a'] })).resolves.toMatchObject({
    movedIds: [],
  });
  expect(updateElement).not.toHaveBeenCalled();
  expect(revisionOf(spaceDoc)).toBe(revision);
  expect(session.entries).toHaveLength(0);
});
