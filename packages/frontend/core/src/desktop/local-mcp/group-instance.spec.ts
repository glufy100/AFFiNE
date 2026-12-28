// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { ComponentInstanceModel } from '@affine/core/blocksuite/group-instance/model';
import { initDocFromProps } from '@affine/core/blocksuite/initialization';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { expect, it, vi } from 'vitest';

import type { Access } from './access';
import { canvasTool } from './canvas';
import { vectorDiagram } from './canvas-vector';
import {
  inspectCanvasGroup,
  inspectCanvasGroupInstance,
  placeCanvasGroupInstance,
} from './group-instance';
import { checkReferences } from './workspace-audit';

function fixture() {
  const ws = new TestWorkspace({ id: 'workspace' });
  ws.meta.initialize();
  const extensions = getStoreManager().config.init().value.get('store');
  const source = ws.createDoc('source').getStore({ extensions });
  const destination = ws.createDoc('destination').getStore({ extensions });
  initDocFromProps(source);
  initDocFromProps(destination);
  const surface = getSurfaceBlock(source)!;
  const a = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[0,0,120,50]',
  });
  const b = surface.addElement({
    type: 'shape',
    shapeType: 'rect',
    xywh: '[200,0,120,50]',
  });
  const edge = surface.addElement({
    type: 'connector',
    source: { id: a, position: [1, 0.5] },
    target: { id: b, position: [0, 0.5] },
  });
  const group = canvasTool(source, {
    name: 'group_canvas',
    args: { docId: source.id, elementIds: [a, b, edge], title: 'network' },
  });
  if (!('elementId' in group) || typeof group.elementId !== 'string')
    throw new Error('Missing group');
  const groupId = group.elementId;
  const stores = new Map([
    [source.id, source],
    [destination.id, destination],
  ]);
  const grants = { create: true, edit: true, delete: true };
  const denied = new Set<string>();
  const can = (p: string, id: string) => !denied.has(p + ':' + id);
  const access = {
    check: vi.fn(),
    grants: () => grants,
    docs: {
      list: {
        nonTrashDocsIds$: { value: [...stores.keys()] },
        doc$: () => ({ value: undefined }),
      },
      open: (id: string) => ({
        release: vi.fn(),
        doc: {
          blockSuiteDoc: stores.get(id),
          title$: { value: id },
          addPriorityLoad: () => vi.fn(),
          waitForSyncReady: async () => {},
        },
      }),
    },
    guard: {
      can: vi.fn(async (p: string, id: string) => can(p, id)),
      can$: (p: string, id: string) => ({ value: can(p, id) }),
    },
  } as unknown as Access;
  const args = {
    docId: destination.id,
    sourceDocId: source.id,
    groupId,
    bounds: { x: 100, y: 100, width: 300, height: 180 },
  };
  return {
    access,
    grants,
    denied,
    source,
    destination,
    surface,
    a,
    groupId,
    args,
  };
}

it('places only a native reference, checks both revisions, and inspects the real authorized definition', async () => {
  const f = fixture();
  const info = await inspectCanvasGroup(f.access, {
    docId: f.source.id,
    groupId: f.groupId,
  });
  expect(info).toMatchObject({
    shapeCount: 2,
    connectorCount: 1,
    memberCount: 3,
  });
  const draft = await placeCanvasGroupInstance(f.access, f.args);
  expect(draft).toMatchObject({ preview: true, memberCount: 3 });
  expect(getSurfaceBlock(f.destination)?.children).toHaveLength(0);
  const apply = (expected: typeof draft) =>
    placeCanvasGroupInstance(f.access, {
      ...f.args,
      preview: false,
      expectedRevision: expected.revision,
      expectedSourceRevision: expected.sourceRevision,
    });
  f.surface.updateElement(f.a, { xywh: '[10,0,120,50]' });
  await expect(apply(draft)).rejects.toMatchObject({
    code: 'REVISION_CONFLICT',
  });
  const result = await apply(await placeCanvasGroupInstance(f.access, f.args));
  expect(result.blockId).toBeDefined();
  if (!result.blockId) throw new Error('Missing instance');
  const model = f.destination.getModelById(result.blockId);
  expect(model).toBeInstanceOf(ComponentInstanceModel);
  if (!(model instanceof ComponentInstanceModel))
    throw new Error('Missing instance model');
  expect(model.props.source).toEqual({
    workspaceId: f.source.workspace.id,
    docId: f.source.id,
    groupId: f.groupId,
  });
  expect(
    Object.keys(model.props)
      .filter(key => !key.endsWith('$'))
      .sort()
  ).toEqual(['index', 'lockedBySelf', 'rotate', 'source', 'xywh'].sort());
  expect(getSurfaceBlock(f.destination)?.elementModels).toHaveLength(0);
  const inspect = { docId: f.destination.id, blockId: result.blockId };
  expect(await inspectCanvasGroupInstance(f.access, inspect)).toMatchObject({
    sourceDocId: f.source.id,
    groupId: f.groupId,
    memberCount: 3,
  });
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue(null);
  try {
    const diagram = vectorDiagram(f.destination, undefined, new Map());
    expect(diagram.svg.textContent).toContain('Linked component (reference)');
    expect(diagram.warnings).toContainEqual({
      elementId: result.blockId,
      code: 'COMPONENT_REFERENCE_ONLY',
    });
  } finally {
    context.mockRestore();
  }
  f.denied.add('Doc_Read:' + f.source.id);
  await expect(
    inspectCanvasGroupInstance(f.access, inspect)
  ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
  await expect(
    placeCanvasGroupInstance(f.access, f.args)
  ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
});

it('rejects missing, unsupported groups or absent grants before placement', async () => {
  const f = fixture();
  await expect(
    placeCanvasGroupInstance(f.access, { ...f.args, groupId: 'fake' })
  ).rejects.toMatchObject({ code: 'INVALID_GROUP' });
  f.grants.edit = false;
  await expect(
    placeCanvasGroupInstance(f.access, f.args)
  ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  f.grants.edit = true;
  f.denied.add('Doc_Update:' + f.destination.id);
  await expect(
    placeCanvasGroupInstance(f.access, f.args)
  ).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
  f.denied.clear();
  await expect(
    placeCanvasGroupInstance(f.access, { ...f.args, preview: false })
  ).rejects.toMatchObject({ code: 'REVISION_REQUIRED' });
  expect(getSurfaceBlock(f.destination)?.children).toHaveLength(0);
});

it('audits unavailable group sources separately from missing eligible groups, without exposing source IDs', async () => {
  const f = fixture();
  const reference = {
    blockId: 'instance',
    component: true,
    componentGroupId: f.groupId,
    target: f.source.id,
  };
  const observed = new Set<string>();
  expect(await checkReferences(f.access, [reference], observed)).toEqual([]);
  expect(observed).toEqual(new Set([f.source.id]));
  const broken = await checkReferences(f.access, [
    { ...reference, componentGroupId: 'missing' },
  ]);
  expect(broken).toMatchObject([
    { code: 'BROKEN_COMPONENT', blockId: 'instance' },
  ]);
  f.denied.add('Doc_Read:' + f.source.id);
  const unavailable = await checkReferences(f.access, [reference]);
  expect(unavailable).toMatchObject([
    { code: 'SOURCE_INACCESSIBLE', blockId: 'instance' },
  ]);
  expect(JSON.stringify(unavailable)).not.toContain(f.groupId);
  expect(unavailable[0]).not.toHaveProperty('sourceDocId');
});
