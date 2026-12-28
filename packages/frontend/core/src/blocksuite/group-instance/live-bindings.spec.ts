// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';
import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

import type { SourceServices } from '../linked-data/source';
import {
  collectGroupBindings,
  createGroupCellReader,
  GroupLiveSources,
} from './live-bindings';

function doc(id: string) {
  const spaceDoc = new Y.Doc();
  return { id, spaceDoc, workspace: { id: 'workspace' } } as Store;
}
const members = [
  { id: 'a', kind: 'shape' },
  { id: 'edge', kind: 'connector' },
] as const;

function setup() {
  const definition = doc('definition');
  const sheet = doc('sheet');
  const other = doc('other');
  const hidden = doc('hidden');
  const stores = [definition, sheet, other, hidden];
  const permission = new Map(
    stores.map(s => [s.id, new BehaviorSubject(true)])
  );
  const trash = new Map(stores.map(s => [s.id, new BehaviorSubject(false)]));
  const visible = new BehaviorSubject(stores.map(s => s.id));
  const release = vi.fn();
  const open = vi.fn((id: string) => ({
    doc: {
      blockSuiteDoc: stores.find(store => store.id === id),
      addPriorityLoad: () => vi.fn(),
      waitForSyncReady: () => Promise.resolve(),
    },
    release: () => release(id),
  }));
  const services = {
    docs: {
      open,
      list: {
        doc$: (id: string) =>
          of(
            trash.has(id)
              ? { trash$: trash.get(id), title$: of(id) }
              : undefined
          ),
        nonTrashDocsIds$: visible,
      },
    },
    guard: {
      can$: (_action: string, id: string) => permission.get(id) ?? of(false),
      revalidateCan: vi.fn(),
    },
  } as unknown as SourceServices;
  const map = spreadsheetMap(definition.spaceDoc);
  const bind = (key: string, sourceDocId: string, cell: string) =>
    map.set(key, JSON.stringify({ sourceDocId, cell }));
  return {
    definition,
    sheet,
    other,
    hidden,
    services,
    open,
    release,
    permission,
    trash,
    visible,
    bind,
    map,
  };
}

describe('scoped live component references', () => {
  it('collects exact eligible descendant keys only; bounds malformed and unrelated refs', () => {
    const { definition, bind, map } = setup();
    bind('shape-label:a', 'sheet', 'A1');
    bind('shape-style:a:fillColor', 'sheet', 'B1');
    bind('connector-style:edge:stroke', 'sheet', 'B2');
    bind('shape-label:neighbor', 'hidden', 'A1');
    bind('connector-style:edge:fillColor', 'hidden', 'A1');
    map.set('connector-label:edge', '{');
    const result = collectGroupBindings(definition, members);
    expect(result.refs.map(ref => ref.key)).toEqual([
      'shape-label:a',
      'shape-style:a:fillColor',
      'connector-style:edge:stroke',
    ]);
    expect(result.unavailable).toBe(1);
    expect(result.refs.every(ref => ref.sourceDocId === 'sheet')).toBe(true);
  });

  it('reads raw cells and safe local formulas, refuses stale linked ranges, hidden merge cells and errors', () => {
    const { sheet } = setup();
    const map = spreadsheetMap(sheet.spaceDoc);
    map.set('A1', '22');
    map.set('B1', '=A1*2');
    map.set('C1', 'private stale');
    map.set('D1', '=1/0');
    let read = createGroupCellReader(map);
    expect(read('A1')).toBe('22');
    expect(read('B1')).toBe('44');
    expect(read('D1')).toBeUndefined();
    map.set('link:C1:C2', 'malformed value');
    read = createGroupCellReader(map);
    expect(read('C1')).toBeUndefined();
    expect(read('B1')).toBeUndefined();
    expect(read('A1')).toBe('22');
    map.delete('link:C1:C2');
    map.set('merge:B1', 'B1:C1');
    read = createGroupCellReader(map);
    expect(read('C1')).toBeUndefined();
    map.set('link:invalid', '{}');
    expect(createGroupCellReader(map)('A1')).toBeUndefined();
  });

  it('opens only exact named authorized sources, handles revocation/rebind and tears down without writes', async () => {
    const {
      definition,
      sheet,
      other,
      hidden,
      bind,
      services,
      permission,
      trash,
      release,
      open,
    } = setup();
    bind('shape-label:a', 'sheet', 'A1');
    bind('shape-style:a:fillColor', 'sheet', 'B1');
    bind('connector-label:edge', 'definition', 'Z1');
    bind('shape-label:neighbor', 'hidden', 'A1');
    spreadsheetMap(definition.spaceDoc).set('Z1', 'Local edge');
    spreadsheetMap(hidden.spaceDoc).set('A1', 'Never opened');
    spreadsheetMap(sheet.spaceDoc).set('A1', 'Original value');
    spreadsheetMap(sheet.spaceDoc).set('B1', '#123456');
    spreadsheetMap(other.spaceDoc).set('A1', 'Replacement value');
    const beforeDefinition = Y.encodeStateAsUpdate(definition.spaceDoc);
    const beforeSheet = Y.encodeStateAsUpdate(sheet.spaceDoc);
    const fresh = vi.fn();
    const live = new GroupLiveSources(fresh);
    const project = () => live.project(definition, 'g', members, services);
    expect(project().values.get('connector-label:edge')).toBe('Local edge');
    await Promise.resolve();
    expect(project().values.get('shape-label:a')).toBe('Original value');
    expect(project().values.get('shape-style:a:fillColor')).toBe('#123456');
    expect(open.mock.calls).toEqual([['sheet']]);
    expect(Y.encodeStateAsUpdate(definition.spaceDoc)).toEqual(
      beforeDefinition
    );
    expect(Y.encodeStateAsUpdate(sheet.spaceDoc)).toEqual(beforeSheet);
    permission.get('sheet')?.next(false);
    expect(project().values.get('shape-label:a')).toBeUndefined();
    expect(release).toHaveBeenCalledWith('sheet');
    bind('shape-label:a', 'other', 'A1');
    expect(project().values.get('shape-label:a')).toBeUndefined();
    await Promise.resolve();
    expect(project().values.get('shape-label:a')).toBe('Replacement value');
    fresh.mockClear();
    spreadsheetMap(other.spaceDoc).set('A1', 'Updated replacement');
    expect(fresh).toHaveBeenCalled();
    expect(project().values.get('shape-label:a')).toBe('Updated replacement');
    trash.get('other')?.next(true);
    expect(project().values.get('shape-label:a')).toBeUndefined();
    expect(project().values.get('connector-label:edge')).toBe('Local edge');
    expect(open.mock.calls).toEqual([['sheet'], ['other']]);
    live.close();
    expect(release.mock.calls).toEqual([['sheet'], ['other']]);
    fresh.mockClear();
    spreadsheetMap(other.spaceDoc).set('A1', 'Unobserved');
    expect(fresh).not.toHaveBeenCalled();
  });
});
