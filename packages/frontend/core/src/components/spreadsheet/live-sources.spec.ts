// @vitest-environment happy-dom

import type { DocsService } from '@affine/core/modules/doc';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import type { Store } from '@blocksuite/affine/store';
import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { bindSources } from './live-sources';
import { projections } from './live-values';

vi.mock('@blocksuite/affine/blocks/surface', () => ({
  getSurfaceBlock: () => undefined,
}));
vi.mock('../../blocksuite/chart/table-source', () => ({}));

function fixture() {
  const destDoc = new Doc();
  const sourceDoc = new Doc();
  const destination = {
    id: 'destination',
    spaceDoc: destDoc,
    getModelsByFlavour: () => [],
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
    can: async () => read.value === true,
    can$: (action: string) => (action === 'Doc_Read' ? read : of(false)),
    revalidateCan: vi.fn(),
  } as unknown as GuardService;
  const binding = bindSources(destination, docs, guard);
  return {
    binding,
    destDoc,
    sourceDoc,
    destMap,
    sourceMap,
    read,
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
