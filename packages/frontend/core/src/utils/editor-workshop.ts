import { getOrCreateI18n, type I18nFuncs } from '@affine/i18n';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type {
  DatabaseBlockModel,
  NoteBlockModel,
} from '@blocksuite/affine/model';
import type { AffineTextAttributes } from '@blocksuite/affine/shared/types';
import { type DeltaInsert, type Store, Text } from '@blocksuite/affine/store';

import { chartBlockFlavour } from '../blocksuite/chart/model';
import type { ButtonConfig } from '../blocksuite/linked-data/actions';
import {
  buttonFlavour,
  linkedDataFlavour,
} from '../blocksuite/linked-data/model';
import { createSheetChart } from '../components/spreadsheet/chart-model';
import { importSpreadsheetCsv } from '../components/spreadsheet/csv';
import { sheetMap } from '../components/spreadsheet/model';
import type { DocsService } from '../modules/doc';
import type { DocCreateOptions } from '../modules/doc/types';
import type { FolderNode } from '../modules/organize';
import type { WorkspaceLocalState } from '../modules/workspace';

type Topic = keyof I18nFuncs extends infer K
  ? K extends `com.affine.workshop.${infer Name}`
    ? Name
    : never
  : never;

// The first workspace is created before the language picker is available.
// Localize the tutorial without changing the app's language or other notes.
function language() {
  const ui = getOrCreateI18n().language;
  return ui === 'fr' ||
    (ui === 'en' && navigator.language?.split('-')[0] === 'fr')
    ? 'fr'
    : 'en';
}
export async function prepareWorkshop() {
  if (language() === 'fr') await getOrCreateI18n().loadLanguages('fr');
}
function translate(key: keyof I18nFuncs) {
  return getOrCreateI18n().t(key, { lng: language() });
}
function copy(key: Topic) {
  return translate(`com.affine.workshop.${key}`);
}

function richText(message: string) {
  return new Text(
    message
      .split('**')
      .map((insert, i) =>
        i % 2 ? { insert, attributes: { bold: true } } : { insert }
      )
  );
}

function line(store: Store, parent: string, key: Topic, type = 'text') {
  return store.addBlock(
    'affine:paragraph',
    { type, text: richText(copy(key)) },
    parent
  );
}

function reference(store: Store, blockId: string) {
  return { blockId, workspaceId: store.workspace.id, docId: store.id };
}

function layout(store: Store, note: string) {
  line(store, note, 'layout', 'h2');
  const columns = store.addBlock('affine:columns', {}, note);
  const left = store.addBlock('affine:column', {}, columns);
  line(store, left, 'left');
  const place = line(store, left, 'place');
  const right = store.addBlock('affine:column', {}, columns);
  line(store, right, 'right');
  line(store, right, 'time');
  line(store, note, 'columns');
  line(store, note, 'layoutCommands');
  const toggle = store.addBlock(
    'affine:paragraph',
    { foldable: true, collapsed: true, text: new Text(copy('reveal')) },
    note
  );
  store.addBlock(
    'affine:list',
    { type: 'todo', checked: false, text: new Text(copy('task')) },
    toggle
  );
  line(store, note, 'sync');
  store.addBlock(
    linkedDataFlavour,
    { kind: 'sync', source: reference(store, place) },
    note
  );
}

// Create ordinary editor blocks so readers can change the input, inspect
// a live dashboard and run the very same actions they can add with /button.
function budget(store: Store, note: string, actionsNote: string) {
  line(store, note, 'data', 'h2');
  line(store, note, 'db');
  const database = store.addBlock(
    'affine:database',
    { title: new Text(copy('project')) },
    note
  );
  const db = store.getModelById(database) as DatabaseBlockModel;
  const source = new DatabaseBlockDataSource(db);
  const cost = source.propertyAdd('end', {
    type: 'number',
    name: copy('cost'),
  });
  const done = source.propertyAdd('end', {
    type: 'checkbox',
    name: copy('done'),
  });
  if (!cost || !done) throw new Error('Missing workshop properties');
  for (const [name, value] of [
    ['food', 12],
    ['music', 8],
  ] as const) {
    const row = store.addBlock(
      'affine:paragraph',
      { text: new Text(copy(name)) },
      database
    );
    source.cellValueChange(row, cost, value);
  }
  source.viewManager.viewAdd('table');
  store.addBlock(
    linkedDataFlavour,
    {
      kind: 'database',
      layout: 'dashboard',
      source: reference(store, database),
    },
    note
  );
  line(store, note, 'dashboard');
  line(store, note, 'linked');

  const button = (config: ButtonConfig) =>
    store.addBlock(buttonFlavour, { config }, actionsNote);
  line(store, actionsNote, 'actions', 'h2');
  line(store, actionsNote, 'run');
  button({
    name: copy('add'),
    color: 'teal',
    actions: [
      { kind: 'rowAction', database, title: copy('flowers') },
      {
        kind: 'statusAction',
        database,
        column: done,
        row: null,
        value: 'true',
      },
    ],
  });
  line(store, actionsNote, 'setup');
  line(store, actionsNote, 'template');
  store.addBlock(
    'affine:paragraph',
    { text: new Text('{{date}}  ·  {{time}}  ·  {{page}}') },
    actionsNote
  );
  button({
    name: translate('com.affine.linked-data.meeting'),
    color: 'blue',
    actions: [
      {
        kind: 'pageAction',
        title: translate('com.affine.linked-data.meeting') + ' · {{date}}',
        body: translate('com.affine.linked-data.meetingBody'),
      },
    ],
  });
}

function spreadsheet(store: Store, note: string) {
  const map = sheetMap({ doc: { yDoc: store.spaceDoc } });
  importSpreadsheetCsv(
    map,
    translate('com.affine.spreadsheet.example.sales-data')
  );
  const sheetChart = createSheetChart(map);
  line(store, note, 'sheets', 'h2');
  line(store, note, 'sheet');
  store.addBlock(chartBlockFlavour, { sheetChart }, note);
  for (const key of ['formula', 'chart', 'style', 'csv', 'canvas'] as const)
    line(store, note, key);
  store.addBlock('affine:paragraph', {}, note);
}

function workshopOptions(): DocCreateOptions {
  return {
    title: copy('title'),
    primaryMode: 'page',
    docProps: {
      paragraph: { text: richText(copy('intro')) },
      onStoreLoad(store, { noteId }) {
        const first = store.getModelById(noteId) as NoteBlockModel;
        store.updateBlock(first, { xywh: '[0,0,660,850]' });
        const page = store.root;
        if (!page) throw new Error('Missing workshop page');
        const next = (index: string, xywh: string) =>
          store.addBlock('affine:note', { index, xywh }, page);
        const data = next('a1', '[740,0,660,1140]');
        const actions = next('a2', '[0,1250,660,780]');
        const sheet = next('a3', '[740,1250,660,1150]');
        layout(store, noteId);
        budget(store, data, actions);
        spreadsheet(store, sheet);
      },
    },
  };
}

export const workshopKey = 'editor-workshop-doc-v1';

export function installWorkshop(
  docs: DocsService,
  folder: FolderNode,
  state: WorkspaceLocalState
) {
  const saved = state.get<string>(workshopKey);
  if (saved) return saved;
  const guide = docs.createDoc(workshopOptions());
  state.set(workshopKey, guide.id);
  folder.createLink('doc', guide.id, folder.indexAt('after'));
  return guide.id;
}

// Only decorate documents just imported from the bundled demo archive.
// Existing workspaces receive a separate guide and keep all user edits.
export async function introduceWorkshop(
  docs: DocsService,
  id: string,
  guideId: string,
  topic: 'welcome' | 'folder'
) {
  const { doc, release } = docs.open(id);
  const stop = doc.addPriorityLoad(10);
  try {
    await doc.waitForSyncReady();
    const store = doc.blockSuiteDoc;
    const note = store.root?.children.find(n => n.flavour === 'affine:note');
    if (!note || store.readonly) return;
    const index = topic === 'welcome' ? Math.min(2, note.children.length) : 0;
    store.addBlock(
      'affine:paragraph',
      { text: richText(copy(topic)) },
      note,
      index
    );
    const text = new Text([
      {
        insert: ' ',
        attributes: { reference: { type: 'LinkedPage', pageId: guideId } },
      },
    ] as DeltaInsert<AffineTextAttributes>[]);
    store.addBlock('affine:paragraph', { text }, note, index + 1);
  } finally {
    stop();
    release();
  }
}
