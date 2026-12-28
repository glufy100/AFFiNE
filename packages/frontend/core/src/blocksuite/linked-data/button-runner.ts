import type { DocsService } from '@affine/core/modules/doc';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  type DatabaseBlockModel,
  databaseCellWritable,
} from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';

import { type Action, hasNewRow, templateLines } from './actions';
import { type Column, displayValue, options } from './data';
import { label } from './labels';
import type { ButtonModel } from './model';

export function databases(store: Store) {
  return store.getModelsByFlavour(['affine:database']) as DatabaseBlockModel[];
}
export function statuses(db: DatabaseBlockModel) {
  return db.props.columns.filter(
    c => c.type === 'checkbox' || (c.type === 'select' && options(c).length)
  );
}
export function values(column: Column) {
  return column.type === 'checkbox'
    ? [
        { id: 'true', value: label('checked') },
        { id: 'false', value: label('unchecked') },
      ]
    : options(column);
}
export function rowTitle(db: DatabaseBlockModel, index: number) {
  return (
    db.children[index]?.text?.toString() ||
    label('targetRow') + ' ' + (index + 1)
  );
}

// Resolve all targets before the first write. The preview also records current
// cell values, so a change from another editor invalidates the confirmation.
export function describe(actions: Action[], sources: DatabaseBlockModel[]) {
  return actions.map((action, index) => {
    if (action.kind === 'pageAction')
      return [action.title, action.body].join('\n');
    if (action.kind === 'insertAction') return action.body;
    const db = sources.find(item => item.id === action.database);
    if (!db) throw new Error('Missing database');
    const data = new DatabaseBlockDataSource(db);
    if (db.store.readonly) throw new Error('Read-only database');
    const name = db.props.title.toString() || label('empty');
    if (action.kind === 'rowAction') return name + ' → ' + action.title;
    const column = statuses(db).find(c => c.id === action.column);
    const choice = column && values(column).find(o => o.id === action.value);
    if (!column || !choice) throw new Error('Missing status');
    let row = label('newRow');
    let before = '';
    if (action.row === null) {
      if (!hasNewRow(actions, index, db.id))
        throw new Error('Missing preceding row action');
    } else {
      const i = db.children.findIndex(c => c.id === action.row);
      if (i < 0) throw new Error('Missing row');
      if (!databaseCellWritable(db, action.row, column.id, 'database'))
        throw new Error('Status belongs to another source of truth');
      row = rowTitle(db, i);
      before =
        displayValue(column, data.cellValueGet(action.row, column.id)) || '—';
    }
    return (
      [name, row, column.name].join(' / ') +
      ' · ' +
      before +
      ' → ' +
      choice.value
    );
  });
}

function insertLines(
  store: Store,
  parent: string,
  index: number,
  body: string
) {
  for (const line of templateLines(body)) {
    const text = new Text(line.text);
    if (line.type === 'todo')
      store.addBlock(
        'affine:list',
        { type: 'todo', checked: false, text },
        parent,
        index++
      );
    else
      store.addBlock(
        'affine:paragraph',
        { type: line.type, text },
        parent,
        index++
      );
  }
  return index;
}

function createPage(docs: DocsService, title: string, body: string) {
  const record = docs.createDoc({
    title,
    primaryMode: 'page',
    docProps: {
      onStoreLoad(store, { noteId, paragraphId }) {
        if (!body) return;
        // Replace only the empty paragraph allocated for this new page.
        const empty = store.getModelById(paragraphId);
        insertLines(store, noteId, 0, body);
        if (empty && !empty.text?.length) store.deleteBlock(empty);
      },
    },
  });
  return { id: record.id, title };
}

// All targets belong to this note. A null row means the last row created
// for this database during this run, never an arbitrary last visible row.
export function runActions(
  model: ButtonModel,
  docs: DocsService,
  actions: Action[],
  sources: DatabaseBlockModel[]
) {
  const { store, parent } = model;
  describe(actions, sources);
  if (!parent || store.readonly) throw new Error('Missing button');
  let index = parent.children.indexOf(model) + 1;
  if (!index) throw new Error('Missing button');
  const pages: { id: string; title: string }[] = [];
  const created = new Map<string, string>();
  store.captureSync();
  try {
    store.transact(() => {
      for (const action of actions) {
        if (action.kind === 'pageAction') {
          pages.push(createPage(docs, action.title, action.body));
        } else if (action.kind === 'insertAction') {
          index = insertLines(store, parent.id, index, action.body);
        } else {
          const db = sources.find(d => d.id === action.database);
          if (!db) throw new Error('Missing database');
          const data = new DatabaseBlockDataSource(db);
          if (action.kind === 'rowAction') {
            // Supply the title at creation. The native table may bind the row
            // before a second text mutation is observed in this transaction.
            const id = store.addBlock(
              'affine:paragraph',
              { text: new Text(action.title) },
              db.id,
              db.children.length
            );
            created.set(db.id, id);
          } else {
            const id = action.row ?? created.get(db.id);
            const column = statuses(db).find(c => c.id === action.column);
            if (!id || !column) throw new Error('Missing target');
            data.cellValueChange(
              id,
              column.id,
              column.type === 'checkbox'
                ? action.value === 'true'
                : action.value
            );
          }
        }
      }
    });
  } finally {
    store.captureSync();
  }
  return pages;
}
