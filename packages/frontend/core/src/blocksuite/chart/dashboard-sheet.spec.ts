// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { TestWorkspace } from '@blocksuite/affine/store/test';
import { describe, expect, it } from 'vitest';

import {
  cellAuthority,
  setSourceExclusive,
} from '../../components/spreadsheet/live-values';
import { spreadsheetMap } from '../../modules/doc/spreadsheet-storage';
import { getStoreManager } from '../manager/store';
import { scheduleSheet } from './dashboard-sheet';

function fixture() {
  const workspace = new TestWorkspace({ id: 'test' });
  workspace.meta.initialize();
  const store = workspace.createDoc('sheet').getStore({
    extensions: getStoreManager().config.init().value.get('store'),
  });
  store.load();
  const map = spreadsheetMap(store.spaceDoc);
  map.set('A1', 'Task');
  map.set('A2', 'Prepare');
  map.set('B1', 'Duration');
  map.set('B2', '3');
  return { store, map, destination: { docId: store.id, blockId: 'schedule' } };
}

describe('schedule sheet authority transfer', () => {
  it('allows explicit local transfer despite current owner and keeps writes gated', async () => {
    const { store, map, destination } = fixture();
    setSourceExclusive(map, 'B2', true);
    const first = scheduleSheet(store, () => true, destination, true);
    expect(first.canWrite?.('2', 'B')).toBe(false);
    expect(first.authority?.('2', 'B')).toEqual({
      selected: false,
      editable: true,
    });
    expect(await first.toggleAuthority?.('2', 'B')).toBe(true);
    const next = scheduleSheet(store, () => true, destination, true);
    expect(next.canWrite?.('2', 'B')).toBe(true);
    expect(await next.write?.('2', 'B', '3', '4')).toBe(true);
    expect(map.get('B2')).toBe('4');
    const owned = scheduleSheet(store, () => true, destination, true);
    expect(owned.authority?.('2', 'B')?.selected).toBe(true);
    expect(await owned.toggleAuthority?.('2', 'B')).toBe(true);
    expect(cellAuthority(map, 'B2')).toBeUndefined();
  });

  it('rejects stale transfers and changed source relations without mutating values', async () => {
    const { store, map, destination } = fixture();
    setSourceExclusive(map, 'B2', true);
    let permitted = true;
    const schedule = scheduleSheet(store, () => permitted, destination, true);
    schedule.authority?.('2', 'B');
    setSourceExclusive(map, 'B2', true, 'different-owner');
    expect(await schedule.toggleAuthority?.('2', 'B')).toBe(false);
    expect(cellAuthority(map, 'B2')).toBe('different-owner');
    const fresh = scheduleSheet(store, () => permitted, destination, true);
    fresh.authority?.('2', 'B');
    permitted = false;
    expect(await fresh.toggleAuthority?.('2', 'B')).toBe(false);
    expect(map.get('B2')).toBe('3');
    const nonlocal = scheduleSheet(store, () => true, destination, false);
    expect(nonlocal.authority?.('2', 'B')).toBeUndefined();
    expect(await nonlocal.toggleAuthority?.('2', 'B')).toBe(false);
    const beforeLink = scheduleSheet(store, () => true, destination, true);
    beforeLink.authority?.('2', 'B');
    map.set(
      'link:B2:B2',
      JSON.stringify({
        range: 'B2:B2',
        sourceDocId: 'other',
        sourceRange: 'A1:A1',
      })
    );
    expect(await beforeLink.toggleAuthority?.('2', 'B')).toBe(false);
    expect(map.get('B2')).toBe('3');
  });
});
