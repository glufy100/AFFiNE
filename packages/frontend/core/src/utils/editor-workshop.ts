import { getOrCreateI18n, type I18nFuncs } from '@affine/i18n';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorMode,
  type DatabaseBlockModel,
  type NoteBlockModel,
  NoteDisplayMode,
  PointStyle,
  ShapeType,
} from '@blocksuite/affine/model';
import type { AffineTextAttributes } from '@blocksuite/affine/shared/types';
import { type DeltaInsert, type Store, Text } from '@blocksuite/affine/store';
import { Text as YText } from 'yjs';

import { chartBlockFlavour } from '../blocksuite/chart/model';
import type { ButtonConfig } from '../blocksuite/linked-data/actions';
import {
  buttonFlavour,
  linkedDataFlavour,
} from '../blocksuite/linked-data/model';
import { placeChart } from '../components/spreadsheet/canvas-charts';
import { toggleSheetCheckbox } from '../components/spreadsheet/cell-checkbox';
import {
  createSheetChart,
  type SheetChart,
} from '../components/spreadsheet/chart-model';
import { importSpreadsheetCsv } from '../components/spreadsheet/csv';
import { setCellStyle } from '../components/spreadsheet/format';
import { type SheetMap, sheetMap } from '../components/spreadsheet/model';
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

function hero(store: Store, note: string) {
  line(store, note, 'hero', 'h1');
  const columns = store.addBlock('affine:columns', {}, note);
  for (const [heading, text, unicode, backgroundColorName] of [
    ['modeNote', 'modeNoteText', '📝', 'blue'],
    ['modeCanvas', 'modeCanvasText', '✏️', 'purple'],
    ['modeSheet', 'modeSheetText', '📊', 'green'],
  ] as const) {
    const column = store.addBlock('affine:column', {}, columns);
    line(store, column, heading, 'h3');
    const card = store.addBlock(
      'affine:callout',
      {
        icon: { type: 'emoji', unicode },
        backgroundColorName,
      },
      column
    );
    line(store, card, text);
  }
  store.addBlock('affine:divider', {}, note);
  line(store, note, 'journey', 'h2');
}

function layout(store: Store, note: string) {
  line(store, note, 'layout', 'h3');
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
  line(store, note, 'data', 'h3');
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
      layout: 'table',
      source: reference(store, database),
    },
    note
  );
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
  line(store, actionsNote, 'actions', 'h3');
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
  return database;
}

function spreadsheet(store: Store, note: string) {
  const map = sheetMap({ doc: { yDoc: store.spaceDoc } });
  importSpreadsheetCsv(
    map,
    translate('com.affine.spreadsheet.example.sales-data')
  );
  map.set('C1', copy('sheetDone'));
  for (const cell of ['C2', 'C3', 'C4']) {
    map.set(cell, '0');
    toggleSheetCheckbox(map, cell);
  }
  map.set('A5', copy('sheetTotal'));
  map.set('B5', '=SUM(B2:B4)');
  for (const cell of ['A1', 'B1', 'C1']) {
    setCellStyle(map, cell, 'background', '#DBEAFE');
    setCellStyle(map, cell, 'color', '#1D4ED8');
    setCellStyle(map, cell, 'bold', '1');
  }
  for (const cell of ['A5', 'B5']) {
    setCellStyle(map, cell, 'background', '#DCFCE7');
    setCellStyle(map, cell, 'color', '#166534');
    setCellStyle(map, cell, 'bold', '1');
  }
  setCellStyle(map, 'B3', 'background', '#FDE68A');
  const sheetChart = createSheetChart(map);
  map.set(
    sheetChart,
    JSON.stringify({
      kind: 'range',
      options: {
        title: copy('sheetTitle'),
        type: 'bar',
        labels: 'A2:A4',
        values: 'B2:B4',
        style: { palette: 'blue', labels: 'value', legend: true },
      },
    } satisfies SheetChart)
  );
  placeChart(map, sheetChart, 'sheet', [265, 360], 420, 270);
  line(store, note, 'sheets', 'h2');
  line(store, note, 'sheet');
  store.addBlock(chartBlockFlavour, { sheetChart }, note);
  for (const key of [
    'sheetHint',
    'formula',
    'chart',
    'style',
    'csv',
    'canvas',
  ] as const)
    line(store, note, key);
  line(store, note, 'finish', 'h2');
  line(store, note, 'finishText');
  store.addBlock('affine:paragraph', {}, note);
  return { map, sheetChart };
}

function canvasBoard(
  store: Store,
  database: string,
  map: SheetMap,
  sheetChart: string
) {
  const surface = getSurfaceBlock(store);
  const page = store.root;
  if (!surface || !page) throw new Error('Missing workshop canvas');
  const shape = (
    title: string,
    x: number,
    y: number,
    width: number,
    height: number,
    fillColor: string,
    strokeColor: string,
    fontSize = 20,
    shapeType = ShapeType.Rect
  ) =>
    surface.addElement({
      type: 'shape',
      shapeType,
      xywh: JSON.stringify([x, y, width, height]),
      text: new YText(title),
      filled: true,
      fillColor,
      strokeColor,
      strokeWidth: 2,
      fontSize,
      radius: shapeType === ShapeType.Rect ? 0.1 : 0,
    });
  const title = copy('canvasTitle');
  shape(title, 0, 0, 1200, 80, '#E0E7FF', '#4338CA', 30);
  shape(copy('canvasFlow'), 20, 110, 660, 45, '#DBEAFE', '#2563EB', 20);
  shape(copy('canvasMetrics'), 720, 110, 460, 45, '#DBEAFE', '#2563EB', 20);
  const idea = shape(
    copy('canvasIdea'),
    20,
    195,
    175,
    85,
    '#E0F2FE',
    '#0369A1',
    22,
    ShapeType.Ellipse
  );
  const plan = shape(
    copy('canvasPlan'),
    260,
    195,
    175,
    85,
    '#DCFCE7',
    '#15803D',
    22
  );
  const ready = shape(
    copy('canvasReady'),
    500,
    195,
    175,
    85,
    '#FEF3C7',
    '#A16207',
    22,
    ShapeType.Diamond
  );
  const connect = (from: string, to: string, dotted = false) =>
    surface.addElement({
      type: 'connector',
      source: { id: from, position: [1, 0.5] },
      target: { id: to, position: [0, 0.5] },
      mode: ConnectorMode.Orthogonal,
      cornerRadius: 16,
      dotted,
      stroke: '#475569',
      strokeWidth: 3,
      rearEndpointStyle: PointStyle.Arrow,
      frontEndpointStyle: PointStyle.None,
    });
  connect(idea, plan);
  connect(plan, ready, true);
  store.addBlock(
    chartBlockFlavour,
    {
      sheetChart,
      xywh: '[720,170,460,295]',
    },
    surface.id
  );
  const live = shape(
    copy('sheetTitle'),
    720,
    480,
    460,
    56,
    '#DCFCE7',
    '#15803D',
    20
  );
  map.set(
    'shape-label:' + live,
    JSON.stringify({
      sourceDocId: store.id,
      cell: 'B3',
      prefix: copy('liveValue'),
    })
  );
  shape(copy('canvasData'), 20, 330, 660, 45, '#DCFCE7', '#15803D', 20);
  const budgetNote = store.addBlock(
    'affine:note',
    {
      xywh: '[20,390,660,460]',
      index: 'a4',
      displayMode: NoteDisplayMode.EdgelessOnly,
    },
    page
  );
  store.addBlock(
    linkedDataFlavour,
    {
      kind: 'database',
      layout: 'table',
      source: reference(store, database),
    },
    budgetNote
  );
  line(store, budgetNote, 'canvasBudgetHint');
  line(store, budgetNote, 'canvasTools');
  shape(copy('canvasInk'), 720, 565, 460, 45, '#F3E8FF', '#7E22CE', 20);
  const pens = [
    ['pen', '#2563EB', 5],
    ['pencil', '#64748B', 4],
    ['fountain', '#7E22CE', 10],
    ['marker', '#EAB308', 22],
  ] as const;
  pens.forEach(([pen, color, lineWidth], i) => {
    const y = 650 + i * 64;
    shape(copy(pen), 720, y - 20, 145, 42, '#F1F5F9', '#CBD5E1', 16);
    surface.addElement({
      type: 'brush',
      inkStyle: pen,
      color,
      lineWidth,
      points: Array.from({ length: 42 }, (_, j) => [
        885 + j * 7,
        y + 14 * Math.sin(j / 4),
        0.25 + 0.7 * Math.sin((j / 41) * Math.PI),
      ]),
    });
  });
}

export function workshopOptions(): DocCreateOptions {
  return {
    title: copy('title'),
    primaryMode: 'page',
    docProps: {
      paragraph: { text: richText(copy('intro')) },
      onStoreLoad(store, { noteId }) {
        const first = store.getModelById(noteId) as NoteBlockModel;
        store.updateBlock(first, { displayMode: NoteDisplayMode.DocOnly });
        const page = store.root;
        if (!page) throw new Error('Missing workshop page');
        const next = (index: string) =>
          store.addBlock(
            'affine:note',
            {
              index,
              displayMode: NoteDisplayMode.DocOnly,
            },
            page
          );
        const data = next('a1');
        const actions = next('a2');
        const guide = next('a3');
        hero(store, noteId);
        layout(store, noteId);
        const database = budget(store, data, actions);
        line(store, guide, 'canvasSection', 'h2');
        line(store, guide, 'canvasGuide');
        line(store, guide, 'canvasTools');
        const { map, sheetChart } = spreadsheet(store, guide);
        canvasBoard(store, database, map, sheetChart);
      },
    },
  };
}

export const workshopKey = 'editor-workshop-doc-v1';
export const welcomeGuideKey = 'editor-workshop-doc-v2';

export function installWorkshop(
  docs: DocsService,
  folder: FolderNode,
  state: WorkspaceLocalState
) {
  const saved = state.get<string>(workshopKey);
  if (saved) return saved;
  const guide = docs.createDoc(workshopOptions());
  state.set(workshopKey, guide.id);
  state.set(welcomeGuideKey, guide.id);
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
