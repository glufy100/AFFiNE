// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { databaseTool } from '@affine/core/desktop/local-mcp/data';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  databaseAuthorityMapKey,
  type DatabaseBlockModel,
  databaseCellKey,
  databaseViewWriter,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { describe, expect, it } from 'vitest';

import { tableChartData } from '../chart/table-source';
import { captureDatabaseProperty } from './database-write';
import { scheduleDatabase } from './gantt-source';

const extensions = getStoreManager().config.init().value.get('store');

function fixture() {
  const workspace = new TestWorkspace({ id: 'test' });
  workspace.meta.initialize();
  const store = workspace.createDoc('source').getStore({ extensions });
  store.load();
  const root = store.addBlock('affine:page', { title: new Text('Source') });
  const note = store.addBlock('affine:note', {}, root);
  const id = store.addBlock(
    'affine:database',
    { title: new Text('Tasks') },
    note
  );
  const db = store.getModelById(id) as DatabaseBlockModel;
  const source = new DatabaseBlockDataSource(db);
  const col = source.propertyAdd('end', { type: 'number', name: 'Cost' })!;
  const row = source.rowAdd('end');
  expect(source.cellValueChange(row, col, 10)).toBe(true);
  return { store, db, source, col, row };
}

describe('canonical native database edits', () => {
  it('writes one source property from linked, Gantt and native chart data and rejects stale captures', () => {
    const { store, db, source, col, row } = fixture();
    const writer = databaseViewWriter('destination', 'linked-block');
    const stale = captureDatabaseProperty(
      db,
      row,
      col,
      () => true,
      writer,
      source
    );
    const edit = captureDatabaseProperty(
      db,
      row,
      col,
      () => true,
      writer,
      source
    );
    expect(edit.value).toBe(10);
    expect(edit.write(12)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(12);
    expect(stale.write(99)).toBe(false);
    const schedule = scheduleDatabase(db, () => true, writer);
    expect(schedule.write?.(row, col, '12', '15')).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(15);
    expect(schedule.write?.(row, col, '12', '18')).toBe(false);
    const view = tableChartData(store, {
      sourceId: db.id,
      title: 'Cost',
      type: 'bar',
      header: false,
      category: 'title',
      measure: col,
      aggregation: 'sum',
    });
    const index = view!.columns.indexOf('Cost');
    expect(view!.rows[0].cells[index].write?.('19')).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(19);
    const invalid = captureDatabaseProperty(
      db,
      row,
      col,
      () => true,
      writer,
      source
    );
    expect(invalid.write(NaN)).toBe(false);
    let allowed = true;
    const denied = captureDatabaseProperty(
      db,
      row,
      col,
      () => allowed,
      writer,
      source
    );
    allowed = false;
    expect(denied.write(20)).toBe(false);
    expect(source.cellValueGet(row, col)).toBe(19);
    expect(store.spaceDoc.share.has(databaseAuthorityMapKey)).toBe(false);
  });

  it('initializes and edits responsive linked properties independently of the native mobile view feature gate', () => {
    const { store, db, source, col, row } = fixture();
    // Model the upstream experimental mobile database UI being disabled.
    Object.defineProperty(source, 'readonly$', { value: { value: true } });
    expect(source.readonly$.value).toBe(true);
    expect(source.cellValueChange(row, col, 12)).toBe(true);
    const writer = databaseViewWriter('destination', 'linked-block');
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        23.75
      )
    ).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(23.75);
    store.readonly = true;
    expect(source.cellValueChange(row, col, 99)).toBe(false);
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        99
      )
    ).toBe(false);
    expect(source.cellValueGet(row, col)).toBe(23.75);
  });

  it('prepares stable writer policy without enabling a premature authority UI', () => {
    const { store, db, source, col, row } = fixture();
    // Internal future-policy test. No user feature creates this metadata.
    const writer = databaseViewWriter('destination', 'linked-block');
    const authority = store.spaceDoc.getMap<string>(databaseAuthorityMapKey);
    const key = databaseCellKey(db.id, row, col);
    authority.set(key, writer);
    expect(source.cellValueChange(row, col, 99)).toBe(false);
    expect(source.cellValueGet(row, col)).toBe(10);
    expect(
      captureDatabaseProperty(db, row, col, () => true, writer, source).write(
        11
      )
    ).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(11);
    expect(() =>
      databaseTool(store, {
        name: 'update_database_cell',
        args: {
          docId: store.id,
          databaseId: db.id,
          rowId: row,
          columnId: col,
          value: 12,
        },
      })
    ).toThrow('read-only');
    source.propertyDelete(col);
    expect(db.props.columns.some(c => c.id === col)).toBe(true);
    source.propertyTypeSet(col, 'rich-text');
    expect(db.props.columns.find(c => c.id === col)?.type).toBe('number');
    source.rowDelete([row]);
    expect(db.children.some(child => child.id === row)).toBe(true);
    authority.delete(key);
    expect(source.cellValueChange(row, col, 17)).toBe(true);
    expect(source.cellValueGet(row, col)).toBe(17);
  });
});
