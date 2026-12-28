// @vitest-environment happy-dom

import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import {
  ConnectorElementModel,
  FrameBlockModel,
  GroupElementModel,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { setSheetCell } from './cell-checkbox';
import { mountSpreadsheet } from './grid';
import { bindSources } from './live-sources';
import {
  canonicalCellWritable,
  canvasLabelBindingKey,
  canvasLabelBindings,
  canWriteLiveCell,
  connectorLabelBindings,
  connectorStyleBindingKey,
  frameLabelBindings,
  groupLabelBindings,
  liveCellAuthority,
  parseConnectorStyleValue,
  parseLabelBinding,
  parseShapeStyleValue,
  parseStyleBindingValue,
  projections,
  setSourceExclusive,
  shapeLabelBindings,
  shapeStyleBindingKey,
  toggleLiveCellAuthority,
  writeLiveCell,
} from './live-values';

const { surfaceMocks } = vi.hoisted(() => ({
  surfaceMocks: new WeakMap<
    object,
    {
      getElementById: (id: string) => object | undefined;
      getElementsByType: (kind: string) => object[];
    }
  >(),
}));
vi.mock('@blocksuite/affine/blocks/surface', () => ({
  getSurfaceBlock: (store: object) => surfaceMocks.get(store),
}));
vi.mock('../../blocksuite/chart/table-source', () => ({}));

function fixture(
  withConnector = false,
  withShape = false,
  withGroup = false,
  withFrame = false
) {
  const destDoc = new Doc();
  const sourceDoc = new Doc();
  let mockTitle: string | undefined;
  const frame = Object.create(FrameBlockModel.prototype) as FrameBlockModel;
  Object.defineProperties(frame, {
    id: { value: 'slide' },
    props: { value: { title: { toString: () => 'Authored slide' } } },
    editLiveLabel: { value: undefined, writable: true },
    liveLabel: {
      get: () => mockTitle,
      set: (value: string | undefined) => {
        mockTitle = value;
      },
    },
    isLocked: { value: () => false },
    // displayTitle uses the model's private local slot.
    _liveLabel: {
      get: () => mockTitle,
    },
  });
  const destination = {
    id: 'destination',
    spaceDoc: destDoc,
    getModelsByFlavour: () => [],
    getModelById: (id: string) =>
      id === 'slide' && withFrame ? frame : undefined,
  } as unknown as Store;
  const source = {
    id: 'source',
    spaceDoc: sourceDoc,
    getModelsByFlavour: () => [],
  } as unknown as Store;
  const destMap = spreadsheetMap(destDoc);
  const sourceMap = spreadsheetMap(sourceDoc);
  sourceMap.set('A1', '42');
  destMap.set(
    'link:A1',
    JSON.stringify({
      sourceDocId: 'source',
      range: 'A1',
      sourceRange: 'A1',
    })
  );
  const read = new BehaviorSubject<boolean | undefined>(false);
  const write = new BehaviorSubject<boolean | undefined>(true);
  const trash = new BehaviorSubject(false);
  const visible = new BehaviorSubject(['destination', 'source']);
  const release = vi.fn();
  const stop = vi.fn();
  let synced = Promise.resolve();
  const open = vi.fn(() => ({
    doc: {
      blockSuiteDoc: source,
      waitForSyncReady: () => synced,
      addPriorityLoad: () => stop,
    },
    release,
  }));
  const docs = {
    open,
    list: {
      nonTrashDocsIds$: visible,
      doc$: () => of({ trash$: trash, title$: of('Source') }),
    },
  } as unknown as DocsService;
  const guard = {
    can: async (action: string) =>
      (action === 'Doc_Read' ? read.value : write.value) === true,
    can$: (action: string) => (action === 'Doc_Read' ? read : write),
    revalidateCan: vi.fn(),
  } as unknown as GuardService;
  // Test the authorized projection independently of the UI renderer; the
  // real connector model and hit testing are covered by its renderer tests.
  const connector = Object.create(
    ConnectorElementModel.prototype
  ) as ConnectorElementModel;
  Object.defineProperties(connector, {
    id: { value: 'wire' },
    discardStash: { value: vi.fn() },
    liveLabel: { value: undefined, writable: true },
    liveStrokeWidth: { value: undefined, writable: true },
    liveStroke: { value: undefined, writable: true },
    strokeWidthBound: { value: false, writable: true },
    strokeBound: { value: false, writable: true },
    editLiveLabel: { value: undefined, writable: true },
    isLocked: { value: () => false },
  });
  const shape = Object.create(ShapeElementModel.prototype) as ShapeElementModel;
  Object.defineProperties(shape, {
    id: { value: 'node' },
    discardStash: { value: vi.fn() },
    filled: { value: false },
    fillColor: { value: '#abcabc' },
    strokeColor: { value: '#000000' },
    strokeWidth: { value: 3 },
    liveStrokeWidth: { value: undefined, writable: true },
    liveStrokeColor: { value: undefined, writable: true },
    liveFillColor: { value: undefined, writable: true },
    strokeWidthBound: { value: false, writable: true },
    fillColorBound: { value: false, writable: true },
    strokeColorBound: { value: false, writable: true },
    isLocked: { value: () => false },
  });
  const group = Object.create(GroupElementModel.prototype) as GroupElementModel;
  Object.defineProperties(group, {
    id: { value: 'module' },
    title: { value: { toString: () => 'Authored module' } },
    liveLabel: { value: undefined, writable: true },
    editLiveLabel: { value: undefined, writable: true },
    isLocked: { value: () => false },
  });
  if (withConnector || withShape || withGroup) {
    surfaceMocks.set(destination, {
      getElementById: id =>
        id === 'wire' && withConnector
          ? connector
          : id === 'node' && withShape
            ? shape
            : id === 'module' && withGroup
              ? group
              : undefined,
      getElementsByType: kind =>
        kind === 'connector' && withConnector
          ? [connector]
          : kind === 'shape' && withShape
            ? [shape]
            : kind === 'group' && withGroup
              ? [group]
              : [],
    });
  }
  if (withConnector) {
    destMap.set(
      canvasLabelBindingKey('connector', 'wire'),
      JSON.stringify({
        sourceDocId: 'source',
        cell: 'A1',
        prefix: 'Rate ',
        suffix: ' Mbps',
      })
    );
  }
  const binding = bindSources(destination, docs, guard);
  return {
    binding,
    connector,
    shape,
    group,
    frame,
    destDoc,
    sourceDoc,
    destMap,
    sourceMap,
    read,
    write,
    trash,
    visible,
    open,
    release,
    stop,
    delay(promise: Promise<void>) {
      synced = promise;
    },
    value: () => projections(destMap)?.cells.get('A1'),
    dispose() {
      binding.release();
      destDoc.destroy();
      sourceDoc.destroy();
    },
  };
}

describe('live spreadsheet sources', () => {
  it('projects a frame title from an authorized source, transfers only canonical authority and clears on revocation', async () => {
    const f = fixture(true, false, false, true);
    try {
      f.destMap.set(
        canvasLabelBindingKey('frame', 'slide'),
        JSON.stringify({ sourceDocId: 'source', cell: 'A1', prefix: 'Slide ' })
      );
      f.read.next(true);
      await vi.waitFor(() => expect(f.frame.displayTitle).toBe('Slide 42'));
      const before = f.destMap.toJSON();
      expect(
        await toggleLiveCellAuthority(f.destMap, 'A1', 'frame:slide', 'source')
      ).toBe(true);
      expect(
        canWriteLiveCell(f.destMap, 'A1', 'source', 'connector:wire')
      ).toBe(false);
      expect(
        await writeLiveCell(
          f.destMap,
          'A1',
          '55',
          '42',
          'source',
          undefined,
          'frame:slide'
        )
      ).toBe(true);
      await vi.waitFor(() => expect(f.frame.displayTitle).toBe('Slide 55'));
      expect(f.frame.props.title.toString()).toBe('Authored slide');
      f.read.next(false);
      await vi.waitFor(() =>
        expect(f.frame.displayTitle).toBe('Source unavailable')
      );
      expect(f.frame.editLiveLabel).toBeUndefined();
      expect(f.destMap.toJSON()).toEqual(before);
      expect(frameLabelBindings(f.destMap).size).toBe(1);
    } finally {
      f.dispose();
    }
  });

  it('exposes exact raw parsers without truncating a selected entry by map order', () => {
    const raw = JSON.stringify({
      sourceDocId: 'source',
      cell: 'A1',
      prefix: 'x'.repeat(250),
    });
    expect(parseLabelBinding(raw)?.prefix?.length).toBe(200);
    expect(
      parseLabelBinding(JSON.stringify({ sourceDocId: 'source', cell: 'bad' }))
    ).toBeUndefined();
    expect(parseStyleBindingValue(raw, 'node', 'strokeWidth')).toEqual({
      elementId: 'node',
      field: 'strokeWidth',
      sourceDocId: 'source',
      cell: 'A1',
    });
    expect(
      parseStyleBindingValue(undefined, 'node', 'strokeWidth')
    ).toBeUndefined();
  });

  it('projects group titles through authorized cells and separate ownership without copying into authored data', async () => {
    const f = fixture(true, false, true);
    try {
      f.destMap.set(
        canvasLabelBindingKey('group', 'module'),
        JSON.stringify({ sourceDocId: 'source', cell: 'A1', prefix: 'Rack ' })
      );
      f.read.next(true);
      await vi.waitFor(() => expect(f.group.displayTitle).toBe('Rack 42'));
      const before = f.destMap.toJSON();
      expect(f.group.editLiveLabel).toBeTypeOf('function');
      expect(
        await toggleLiveCellAuthority(f.destMap, 'A1', 'group:module', 'source')
      ).toBe(true);
      expect(
        canWriteLiveCell(f.destMap, 'A1', 'source', 'connector:wire')
      ).toBe(false);
      expect(
        await writeLiveCell(
          f.destMap,
          'A1',
          '51',
          '42',
          'source',
          undefined,
          'group:module'
        )
      ).toBe(true);
      await vi.waitFor(() => expect(f.group.displayTitle).toBe('Rack 51'));
      expect(f.connector.liveLabel).toBe('Rate 51 Mbps');
      expect(f.group.title.toString()).toBe('Authored module');
      f.read.next(false);
      await vi.waitFor(() =>
        expect(f.group.displayTitle).toBe('Source unavailable')
      );
      expect(f.group.editLiveLabel).toBeUndefined();
      expect(f.destMap.toJSON()).toEqual(before);
      expect(groupLabelBindings(f.destMap).size).toBe(1);
      expect(canvasLabelBindings(f.destMap).get('module')?.kind).toBe('group');
    } finally {
      f.dispose();
    }
  });

  it('projects typed shape styles and formula results with independent authority and safe revocation', async () => {
    const f = fixture(true, true);
    try {
      f.sourceMap.set('B1', '#AB00FF');
      f.sourceMap.set('C1', '#114455');
      f.sourceMap.set('D1', '=2+3');
      for (const [field, cell] of [
        ['fillColor', 'B1'],
        ['strokeColor', 'C1'],
        ['strokeWidth', 'D1'],
      ] as const)
        f.destMap.set(
          shapeStyleBindingKey('node', field),
          JSON.stringify({ sourceDocId: 'source', cell })
        );
      f.destMap.set(
        connectorStyleBindingKey('wire', 'stroke'),
        JSON.stringify({ sourceDocId: 'source', cell: 'C1' })
      );
      f.read.next(true);
      await vi.waitFor(() => expect(f.shape.displayStrokeWidth).toBe(5));
      expect(f.shape.displayFilled).toBe(true);
      expect(f.shape.displayFillColor).toBe('#ab00ff');
      expect(f.shape.displayStrokeColor).toBe('#114455');
      expect(f.connector.liveStroke).toBe('#114455');
      expect(f.shape.editLiveStrokeWidth).toBeUndefined();
      const before = f.destMap.toJSON();
      expect(
        await toggleLiveCellAuthority(
          f.destMap,
          'C1',
          'shape:node:strokeColor',
          'source'
        )
      ).toBe(true);
      expect(
        canWriteLiveCell(f.destMap, 'C1', 'source', 'connector:wire:stroke')
      ).toBe(false);
      expect(
        await writeLiveCell(
          f.destMap,
          'C1',
          '#998877',
          '#114455',
          'source',
          undefined,
          'shape:node:strokeColor'
        )
      ).toBe(true);
      await vi.waitFor(() => expect(f.connector.liveStroke).toBe('#998877'));
      expect(f.shape.displayStrokeColor).toBe('#998877');
      f.sourceMap.set('D1', '=8+9');
      await vi.waitFor(() => expect(f.shape.displayStrokeWidth).toBe(3));
      f.sourceMap.set('B1', 'transparent');
      await vi.waitFor(() => expect(f.shape.displayFilled).toBe(false));
      expect(f.shape.fillColorBound).toBe(true);
      f.read.next(false);
      await vi.waitFor(() =>
        expect(f.shape.displayStrokeColor).toBe('#000000')
      );
      expect(f.shape.editLiveStrokeColor).toBeUndefined();
      expect(f.shape.strokeColorBound).toBe(true);
      expect(f.destMap.toJSON()).toEqual(before);
    } finally {
      f.dispose();
    }
    expect(parseShapeStyleValue('fillColor', '#F00')).toBeUndefined();
    expect(parseShapeStyleValue('strokeWidth', 'Infinity')).toBeUndefined();
  });

  it('projects validated connector styles with independent source ownership and clears on revocation', async () => {
    const f = fixture(true);
    try {
      f.sourceMap.set('B1', '5.5');
      f.sourceMap.set('C1', '#AB00FF');
      f.destMap.set(
        connectorStyleBindingKey('wire', 'strokeWidth'),
        JSON.stringify({ sourceDocId: 'source', cell: 'B1' })
      );
      f.destMap.set(
        connectorStyleBindingKey('wire', 'stroke'),
        JSON.stringify({ sourceDocId: 'source', cell: 'C1' })
      );
      f.read.next(true);
      await vi.waitFor(() => expect(f.connector.liveStrokeWidth).toBe(5.5));
      expect(f.connector.liveStroke).toBe('#ab00ff');
      expect(f.connector.strokeWidthBound).toBe(true);
      expect(f.connector.discardStash).toHaveBeenCalledWith('strokeWidth');
      expect(f.connector.strokeBound).toBe(true);
      const before = f.destMap.toJSON();
      expect(
        await toggleLiveCellAuthority(
          f.destMap,
          'B1',
          'connector:wire:strokeWidth',
          'source'
        )
      ).toBe(true);
      expect(
        canWriteLiveCell(f.destMap, 'B1', 'source', 'connector:wire:stroke')
      ).toBe(false);
      expect(
        canWriteLiveCell(
          f.destMap,
          'B1',
          'source',
          'connector:wire:strokeWidth'
        )
      ).toBe(true);
      f.sourceMap.set('B1', '128');
      await vi.waitFor(() =>
        expect(f.connector.liveStrokeWidth).toBeUndefined()
      );
      expect(f.connector.strokeWidthBound).toBe(true);
      f.read.next(false);
      await vi.waitFor(() => expect(f.connector.liveStroke).toBeUndefined());
      expect(f.connector.editLiveStroke).toBeUndefined();
      expect(f.connector.strokeBound).toBe(true);
      expect(f.destMap.toJSON()).toEqual(before);
    } finally {
      f.dispose();
    }
    expect(parseConnectorStyleValue('strokeWidth', '1e1')).toBeUndefined();
    expect(parseConnectorStyleValue('strokeWidth', '-1')).toBeUndefined();
    expect(
      parseConnectorStyleValue('stroke', 'url(https://example.com)')
    ).toBeUndefined();
  });

  it('projects a connector from an authorized cell without serializing its text or authority in the destination', async () => {
    const f = fixture(true);
    const destUpdates = vi.fn();
    f.destDoc.on('update', destUpdates);
    try {
      await f.binding.ready;
      expect(f.connector.liveLabel).toBe('Source unavailable');
      expect(f.connector.editLiveLabel).toBeUndefined();
      f.read.next(true);
      await vi.waitFor(() => {
        expect(f.connector.liveLabel).toBe('Rate 42 Mbps');
        expect(f.connector.editLiveLabel).toBeTypeOf('function');
      });
      expect(
        await toggleLiveCellAuthority(
          f.destMap,
          'A1',
          'connector:wire',
          'source',
          () => true
        )
      ).toBe(true);
      expect(
        liveCellAuthority(f.destMap, 'A1', 'connector:wire', 'source')
      ).toEqual({
        selected: true,
        editable: true,
      });
      expect(f.sourceMap.get('authority:A1')).toBe(
        JSON.stringify(['destination', 'connector:wire', 'A1'])
      );
      expect(f.destMap.has('authority:A1')).toBe(false);
      expect(canonicalCellWritable(f.sourceMap, 'A1')).toBe(false);
      expect(
        await writeLiveCell(
          f.destMap,
          'A1',
          '987654321',
          '42',
          'source',
          () => true,
          'connector:wire'
        )
      ).toBe(true);
      expect(f.sourceMap.get('A1')).toBe('987654321');
      expect(f.connector.liveLabel).toBe('Rate 987654321 Mbps');
      expect(destUpdates).not.toHaveBeenCalled();
      expect(JSON.stringify(f.destMap.toJSON())).not.toContain('987654321');

      f.read.next(false);
      await vi.waitFor(() => {
        expect(f.connector.liveLabel).toBe('Source unavailable');
        expect(f.connector.editLiveLabel).toBeUndefined();
      });
      expect(destUpdates).not.toHaveBeenCalled();
      expect(
        await writeLiveCell(
          f.destMap,
          'A1',
          '2',
          '987654321',
          'source',
          () => true,
          'connector:wire'
        )
      ).toBe(false);
    } finally {
      f.dispose();
    }
    expect(f.connector.liveLabel).toBeUndefined();
    expect(f.connector.editLiveLabel).toBeUndefined();
  });

  it('keeps historical shape keys and connector IDs distinct with a combined binding limit', () => {
    const doc = new Doc();
    try {
      const map = spreadsheetMap(doc);
      const binding = JSON.stringify({ sourceDocId: 'source', cell: 'A1' });
      for (let i = 0; i < 99; i++)
        map.set(canvasLabelBindingKey('shape', 'shape-' + i), binding);
      map.set(canvasLabelBindingKey('connector', 'wire'), binding);
      map.set(canvasLabelBindingKey('connector', 'extra'), binding);
      map.set(
        canvasLabelBindingKey('connector', 'bad'),
        JSON.stringify({ sourceDocId: 'source', cell: '!' })
      );
      expect(shapeLabelBindings(map).size).toBe(99);
      expect(connectorLabelBindings(map).size).toBe(2);
      expect(canvasLabelBindings(map).size).toBe(100);
      expect(canvasLabelBindings(map).get('shape-98')?.kind).toBe('shape');
      expect(canvasLabelBindings(map).get('wire')?.kind).toBe('connector');
      expect(canvasLabelBindings(map).has('extra')).toBe(false);
      for (let i = 0; i < 101; i++)
        map.set(canvasLabelBindingKey('group', 'module-' + i), binding);
      expect(groupLabelBindings(map).size).toBe(100);
      expect(canvasLabelBindings(map).size).toBe(200);
      expect(canvasLabelBindings(map).get('wire')?.kind).toBe('connector');
      expect(canvasLabelBindings(map).get('module-99')?.kind).toBe('group');
      expect(canvasLabelBindings(map).has('module-100')).toBe(false);
      for (let i = 0; i < 101; i++)
        map.set(canvasLabelBindingKey('frame', 'slide-' + i), binding);
      expect(frameLabelBindings(map).size).toBe(100);
      expect(canvasLabelBindings(map).size).toBe(300);
      expect(canvasLabelBindings(map).get('slide-99')?.kind).toBe('frame');
      expect(canvasLabelBindings(map).has('slide-100')).toBe(false);
    } finally {
      doc.destroy();
    }
  });

  it('resolves an initially denied source after access is restored without reopening destination', async () => {
    const f = fixture();
    try {
      await f.binding.ready;
      expect(f.value()).toBe('#REF!');
      expect(f.open).not.toHaveBeenCalled();
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      f.read.next(false);
      expect(f.value()).toBe('#REF!');
      expect(f.release).toHaveBeenCalledOnce();
      f.sourceMap.set('A1', '43');
      expect(f.value()).toBe('#REF!');
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('43'));
      expect(f.open).toHaveBeenCalledTimes(2);
      expect(f.destMap.has('A1')).toBe(false);
    } finally {
      f.dispose();
    }
    expect(f.release).toHaveBeenCalledTimes(2);
  });

  it('writes linked sheet and chart values through to the canonical source only', async () => {
    const f = fixture();
    try {
      await f.binding.ready;
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      expect(canWriteLiveCell(f.destMap, 'A1')).toBe(true);
      expect(await writeLiveCell(f.destMap, 'A1', '43', '42')).toBe(true);
      expect(f.sourceMap.get('A1')).toBe('43');
      expect(f.value()).toBe('43');
      expect(f.destMap.has('A1')).toBe(false);
      expect(await writeLiveCell(f.destMap, 'A1', '44', '43', 'source')).toBe(
        true
      );
      expect(f.value()).toBe('44');
      expect(await writeLiveCell(f.destMap, 'A1', '45', '43')).toBe(false);
      expect(f.value()).toBe('44');
      setSourceExclusive(f.sourceMap, 'A1', true);
      expect(canWriteLiveCell(f.destMap, 'A1')).toBe(false);
      expect(await writeLiveCell(f.destMap, 'A1', '45', '44')).toBe(false);
      expect(f.sourceMap.get('A1')).toBe('44');
      setSourceExclusive(f.sourceMap, 'A1', false);
      f.write.next(false);
      expect(canWriteLiveCell(f.destMap, 'A1')).toBe(false);
      expect(await writeLiveCell(f.destMap, 'A1', '45', '44')).toBe(false);
      expect(f.value()).toBe('44');
      f.write.next(true);
      expect(canWriteLiveCell(f.destMap, 'A1')).toBe(true);
      f.sourceMap.set('A1', '=2+2');
      expect(canWriteLiveCell(f.destMap, 'A1')).toBe(false);
      expect(await writeLiveCell(f.destMap, 'A1', '45', '4')).toBe(false);
      expect(f.sourceMap.get('A1')).toBe('=2+2');
    } finally {
      f.dispose();
    }
  });

  it('can assign, transfer and release authority to an explicit linked view', async () => {
    const f = fixture();
    try {
      await f.binding.ready;
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      expect(liveCellAuthority(f.destMap, 'A1', 'sheet')).toEqual({
        selected: false,
        editable: true,
      });
      expect(await toggleLiveCellAuthority(f.destMap, 'A1', 'sheet')).toBe(
        true
      );
      expect(liveCellAuthority(f.destMap, 'A1', 'sheet').selected).toBe(true);
      expect(canonicalCellWritable(f.sourceMap, 'A1')).toBe(false);
      setSheetCell(f.sourceMap, 'A1', '999');
      expect(f.sourceMap.get('A1')).toBe('42');
      expect(canWriteLiveCell(f.destMap, 'A1', undefined, 'sheet')).toBe(true);
      expect(canWriteLiveCell(f.destMap, 'A1', undefined, 'canvas-grid')).toBe(
        false
      );
      expect(
        await writeLiveCell(
          f.destMap,
          'A1',
          '43',
          '42',
          undefined,
          undefined,
          'sheet'
        )
      ).toBe(true);
      expect(f.value()).toBe('43');
      expect(
        await toggleLiveCellAuthority(f.destMap, 'A1', 'shape:one', 'source')
      ).toBe(true);
      expect(canWriteLiveCell(f.destMap, 'A1', undefined, 'sheet')).toBe(false);
      expect(canWriteLiveCell(f.destMap, 'A1', 'source', 'shape:one')).toBe(
        true
      );
      expect(
        await writeLiveCell(
          f.destMap,
          'A1',
          '44',
          '43',
          'source',
          undefined,
          'shape:one'
        )
      ).toBe(true);
      expect(f.value()).toBe('44');
      expect(
        await toggleLiveCellAuthority(f.destMap, 'A1', 'shape:one', 'source')
      ).toBe(true);
      expect(canonicalCellWritable(f.sourceMap, 'A1')).toBe(true);
      expect(f.destMap.has('A1')).toBe(false);
    } finally {
      f.dispose();
    }
  });

  it('edits the original through the linked grid formula bar and transfers its authority', async () => {
    const f = fixture();
    const host = document.createElement('div');
    const originalHost = document.createElement('div');
    document.body.append(host, originalHost);
    const disposers: (() => void)[] = [];
    try {
      await f.binding.ready;
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      disposers.push(
        mountSpreadsheet(host, f.destMap, false),
        mountSpreadsheet(originalHost, f.sourceMap, false)
      );
      const input = (root: HTMLElement) =>
        root.querySelector<HTMLInputElement>(
          'input[aria-label="Value or formula"]'
        )!;
      const authority = Array.from(host.querySelectorAll('button')).find(
        b => b.textContent === 'Source of truth'
      )!;
      expect(input(host).readOnly).toBe(false);
      input(host).value = '123';
      input(host).dispatchEvent(new Event('input'));
      input(host).form!.dispatchEvent(
        new Event('submit', { cancelable: true })
      );
      await vi.waitFor(() => expect(f.sourceMap.get('A1')).toBe('123'));
      expect(f.destMap.has('A1')).toBe(false);
      host.querySelector<HTMLElement>('[data-address="A1"]')!.click();
      authority.click();
      await vi.waitFor(() =>
        expect(authority.getAttribute('aria-pressed')).toBe('true')
      );
      expect(input(originalHost).readOnly).toBe(true);
      expect(input(host).readOnly).toBe(false);
      authority.click();
      await vi.waitFor(() => expect(input(originalHost).readOnly).toBe(false));
    } finally {
      disposers.forEach(dispose => dispose());
      f.dispose();
      host.remove();
      originalHost.remove();
    }
  });

  it('rejects stale permission and changed source after a write begins', async () => {
    const f = fixture();
    try {
      await f.binding.ready;
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      const permission = writeLiveCell(f.destMap, 'A1', '43', '42');
      f.write.next(false);
      expect(await permission).toBe(false);
      expect(f.sourceMap.get('A1')).toBe('42');
      f.write.next(true);
      const stale = writeLiveCell(f.destMap, 'A1', '43', '42');
      f.sourceMap.set('A1', '44');
      expect(await stale).toBe(false);
      expect(f.sourceMap.get('A1')).toBe('44');
    } finally {
      f.dispose();
    }
  });

  it('never publishes a delayed load after revocation, then recovers on a later grant', async () => {
    const f = fixture();
    try {
      await f.binding.ready;
      const load = Promise.withResolvers<void>();
      f.delay(load.promise);
      f.read.next(true);
      expect(f.open).toHaveBeenCalledOnce();
      f.read.next(false);
      load.resolve();
      await load.promise;
      expect(f.value()).toBe('#REF!');
      expect(f.release).toHaveBeenCalledOnce();
      f.read.next(true);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      f.trash.next(true);
      f.visible.next(['destination']);
      expect(f.value()).toBe('#REF!');
      f.visible.next(['destination', 'source']);
      f.trash.next(false);
      await vi.waitFor(() => expect(f.value()).toBe('42'));
      expect(f.destMap.has('A1')).toBe(false);
    } finally {
      f.dispose();
    }
  });
});
