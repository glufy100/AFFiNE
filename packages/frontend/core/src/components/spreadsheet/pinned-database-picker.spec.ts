// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import type { SourceServices } from '@affine/core/blocksuite/linked-data/source';
import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { BehaviorSubject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { LinkSpec } from './live-values';
import { mountPinnedDatabasePicker } from './pinned-database-picker';
import {
  validateLinkDestination,
  validatePinnedRelation,
} from './pinned-database-relation';

const extensions = getStoreManager().config.init().value.get('store');
function fixture() {
  const workspace = new TestWorkspace({ id: 'test' });
  workspace.meta.initialize();
  function create(id: string) {
    const store = workspace.createDoc(id).getStore({ extensions });
    store.load();
    const root = store.addBlock('affine:page', { title: new Text(id) });
    const note = store.addBlock('affine:note', {}, root);
    return { store, note };
  }
  const source = create('source'),
    destination = create('destination');
  const id = source.store.addBlock(
    'affine:database',
    { title: new Text('Budget') },
    source.note
  );
  const db = source.store.getModelById(id) as DatabaseBlockModel;
  const data = new DatabaseBlockDataSource(db);
  const cost = data.propertyAdd('end', { type: 'number', name: 'Cost' })!;
  const booked = data.propertyAdd('end', { type: 'checkbox', name: 'Booked' })!;
  const text = data.propertyAdd('end', {
    type: 'rich-text',
    name: 'Description',
  })!;
  const row1 = source.store.addBlock(
    'affine:paragraph',
    { text: new Text('Snacks') },
    db
  );
  const row2 = source.store.addBlock(
    'affine:paragraph',
    { text: new Text('Music') },
    db
  );
  data.cellValueChange(row1, cost, 12);
  data.cellValueChange(row2, cost, 8);
  data.cellValueChange(row1, booked, false);
  data.cellValueChange(row2, booked, true);
  const spec: LinkSpec = {
    sourceDocId: source.store.id,
    databaseId: id,
    rowIds: [row2, row1],
    columns: [cost, booked],
    header: true,
    range: 'A1:B3',
  };
  const map = spreadsheetMap(destination.store.spaceDoc);
  const permission = {
    sourceRead: new BehaviorSubject(true),
    destinationRead: new BehaviorSubject(true),
    sourceWrite: new BehaviorSubject(false),
    destinationWrite: new BehaviorSubject(true),
  };
  const can$ = (action: string, docId: string) =>
    action === 'Doc_Read'
      ? docId === 'source'
        ? permission.sourceRead
        : permission.destinationRead
      : docId === 'source'
        ? permission.sourceWrite
        : permission.destinationWrite;
  const can = vi.fn(
    async (action: string, id: string) => can$(action, id).value
  );
  const release = vi.fn(),
    stop = vi.fn();
  const records = new Map(
    ['source', 'destination'].map(id => [
      id,
      new BehaviorSubject({
        title$: new BehaviorSubject(
          id === 'source' ? 'Source page' : 'Destination page'
        ),
        trash$: new BehaviorSubject(false),
      }),
    ])
  );
  const services = {
    docs: {
      list: {
        nonTrashDocsIds$: new BehaviorSubject(['source', 'destination']),
        doc$: (id: string) => records.get(id),
      },
      open: () => ({
        doc: {
          blockSuiteDoc: source.store,
          waitForSyncReady: () => Promise.resolve(),
          addPriorityLoad: () => stop,
        },
        release,
      }),
    },
    guard: { can, can$, revalidateCan: vi.fn() },
  } as unknown as SourceServices;
  return {
    source,
    destination,
    db,
    data,
    spec,
    map,
    text,
    services,
    permission,
    can,
    release,
    stop,
  };
}
const button = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll('button')].find(b => b.textContent === name)!;
async function selectSource(dialog: HTMLDialogElement, db: DatabaseBlockModel) {
  const [page, table] = dialog.querySelectorAll('select');
  await vi.waitFor(() =>
    expect([...page.options].some(o => o.value === 'source')).toBe(true)
  );
  page.value = 'source';
  page.dispatchEvent(new Event('change'));
  await vi.waitFor(() =>
    expect([...table.options].some(o => o.value === db.id)).toBe(true)
  );
  table.value = db.id;
  table.dispatchEvent(new Event('change'));
  for (const name of ['Music', 'Snacks', 'Cost', 'Booked'])
    dialog
      .querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
      .click();
}

describe('pinned relation validation and native UI', () => {
  it('validates exact native scalar identities and refuses occupied metadata without mutating', () => {
    const { source, map, spec, text } = fixture();
    expect(validatePinnedRelation(source.store, spec)).toBe(true);
    expect(
      validatePinnedRelation(source.store, { ...spec, range: 'A1:A3' })
    ).toBe(false);
    expect(
      validatePinnedRelation(source.store, {
        ...spec,
        columns: [text, spec.columns![0]],
      })
    ).toBe(false);
    expect(validateLinkDestination(map, 'a1:b3')).toEqual({ range: 'A1:B3' });
    for (const [key, value] of [
      ['A1', 'literal'],
      ['checkbox:A1', '1'],
      ['authority:A1', 'sheet'],
      ['merge:A1', 'A1:B2'],
      ['link:A1:B3', 'malformed'],
    ]) {
      map.set(key, value);
      expect(validateLinkDestination(map, 'A1:B3')).toEqual({
        error: 'occupied',
      });
      expect(map.size).toBe(1);
      map.delete(key);
    }
  });
  it('previews ordered canonical data, creates metadata only and releases its source lease (read-only source is permitted)', async () => {
    const { destination, db, map, services, spec, release } = fixture();
    const picker = mountPinnedDatabasePicker(map, {
      ...services,
      destination: destination.store,
      current: () => true,
    });
    try {
      picker.open('A1');
      const dialog = document.querySelector('dialog')!;
      await selectSource(dialog, db);
      button(dialog, 'Preview relation').click();
      await vi.waitFor(() =>
        expect(dialog.querySelector('table')?.textContent).toContain(
          '8TRUE12FALSE'
        )
      );
      expect(map.size).toBe(0);
      button(dialog, 'Create relation').click();
      await vi.waitFor(() => expect(map.size).toBe(1));
      expect(JSON.parse(map.get('link:A1:B3')!)).toEqual(spec);
      expect(map.has('A2')).toBe(false);
      await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
    } finally {
      picker.dispose();
    }
  });
  it('discards preview and never commits when source permission is revoked during confirmation', async () => {
    const { destination, db, map, services, permission, can, release } =
      fixture();
    const picker = mountPinnedDatabasePicker(map, {
      ...services,
      destination: destination.store,
      current: () => true,
    });
    try {
      picker.open('A1');
      const dialog = document.querySelector('dialog')!;
      await selectSource(dialog, db);
      button(dialog, 'Preview relation').click();
      await vi.waitFor(() =>
        expect(button(dialog, 'Create relation').disabled).toBe(false)
      );
      const deferred = Promise.withResolvers<boolean>();
      can.mockImplementationOnce(() => deferred.promise);
      button(dialog, 'Create relation').click();
      permission.sourceRead.next(false);
      deferred.resolve(true);
      await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
      expect(dialog.querySelector('table')).toBeNull();
      expect(map.size).toBe(0);
    } finally {
      picker.dispose();
    }
  });
});
