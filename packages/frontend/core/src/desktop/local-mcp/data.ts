import {
  buttonSchema,
  resolveActions,
} from '@affine/core/blocksuite/linked-data/actions';
import { hasLiveButtonPermissions } from '@affine/core/blocksuite/linked-data/button-permissions';
import {
  databases,
  describe,
  runActions,
} from '@affine/core/blocksuite/linked-data/button-runner';
import {
  accepts,
  type Column,
  displayValue,
  options,
} from '@affine/core/blocksuite/linked-data/data';
import {
  captureDatabaseProperty,
  captureDatabaseTitle,
} from '@affine/core/blocksuite/linked-data/database-write';
import {
  buttonFlavour,
  type ButtonModel,
  isScheduleLayout,
  linkedDataFlavour,
  type LinkedDataModel,
  type LinkedProps,
} from '@affine/core/blocksuite/linked-data/model';
import { hasSpreadsheetCells } from '@affine/core/components/spreadsheet/model';
import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import {
  type DatabaseBlockModel,
  hasDatabaseAuthority,
} from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { nanoid } from 'nanoid';

import {
  type Access,
  type Args,
  assertReadableNow,
  type Call,
  container,
  McpError,
  pageOf,
  requireBlock,
  withPage,
} from './access';

type Row = Args<'create_database'>['rows'] extends (infer R)[] | undefined
  ? R
  : never;
type Field = Args<'add_database_column'>['column'];

function makeOptions(names: string[]) {
  if (new Set(names).size !== names.length)
    throw new McpError('Duplicate options.');
  return names.map(value => ({
    id: nanoid(),
    value,
    color: 'var(--affine-v2-chip-label-blue)',
  }));
}
function prepareField(field: Field) {
  if (field.options && field.type !== 'multi-select' && field.type !== 'select')
    throw new McpError('Options require select or multi-select.');
  return { ...field, data: { options: makeOptions(field.options ?? []) } };
}

function convert(
  field: { type: string; data?: unknown },
  value: Row['values'][number]
) {
  if (value === null) return null;
  if (Array.isArray(value) && field.type !== 'multi-select')
    throw new McpError('Only multi-select properties accept lists.');
  switch (field.type) {
    case 'rich-text':
      // Existing rich text is patched in place by captureDatabaseProperty.
      // Reading a detached Y.Text before it is stored returns an empty string.
      return String(value);
    case 'checkbox':
      if (typeof value === 'boolean') return value;
      break;
    case 'number':
    case 'date':
    case 'progress':
      if (typeof value === 'number') return value;
      break;
    case 'link':
      if (typeof value === 'string' && /^https?:\/\//i.test(value))
        return value;
      break;
    case 'select':
    case 'multi-select': {
      const choices = options(field as Column);
      const ids = (Array.isArray(value) ? value : [value]).map(item => {
        const option =
          choices.find(o => o.id === item) ??
          choices.find(o => o.value === item);
        if (!option) throw new McpError('Unknown select option.');
        return option.id;
      });
      return field.type === 'select' ? ids[0] : [...new Set(ids)];
    }
  }
  throw new McpError('Invalid value for column type ' + field.type + '.');
}
function prepare(row: Row, columns: { type: string }[]) {
  if (row.values.length !== columns.length)
    throw new McpError(
      'Supply one value per column, using null to skip a cell.'
    );
  return {
    title: row.title,
    values: row.values.map((value, i) => {
      const converted = convert(columns[i], value);
      return columns[i].type === 'rich-text' && typeof converted === 'string'
        ? new Text(converted)
        : converted;
    }),
  };
}

function addRow(
  db: DatabaseBlockModel,
  source: DatabaseBlockDataSource,
  ids: string[],
  row: ReturnType<typeof prepare>
) {
  const rowId = db.store.addBlock(
    'affine:paragraph',
    { text: new Text(row.title) },
    db.id,
    db.children.length
  );
  row.values.forEach((value, i) => {
    if (value !== null) source.cellValueChange(rowId, ids[i], value);
  });
  return rowId;
}
function addField(
  source: DatabaseBlockDataSource,
  field: ReturnType<typeof prepareField>
) {
  const id = source.propertyAdd('end', field);
  if (!id) throw new McpError('Cannot create property.');
  if (field.options) source.propertyDataSet(id, field.data);
  return id;
}

export function databaseTool(
  store: Store,
  call: Call<
    | 'rename_database_column'
    | 'delete_database_column'
    | 'add_database_option'
    | 'create_database'
    | 'read_database'
    | 'add_database_column'
    | 'add_database_row'
    | 'update_database_cell'
    | 'delete_database_row'
  >
) {
  if (call.name === 'create_database') {
    const { parentId, title, columns, rows = [] } = call.args;
    const properties = columns.map(prepareField);
    const prepared = rows.map(row => prepare(row, properties));
    const databaseId = store.addBlock(
      'affine:database',
      { title: new Text(title) },
      container(store, parentId)
    );
    const db = requireBlock(store, databaseId) as DatabaseBlockModel;
    const source = new DatabaseBlockDataSource(db);
    const fields = properties.map(field => addField(source, field));
    const rowIds = prepared.map(row => addRow(db, source, fields, row));
    source.viewManager.viewAdd('table');
    return { databaseId, fields, rowIds };
  }
  const db = requireBlock(
    store,
    call.args.databaseId,
    'affine:database'
  ) as DatabaseBlockModel;
  const source = new DatabaseBlockDataSource(db);
  const columns = db.props.columns.filter(
    c => c.type !== 'title' && c.type !== 'type'
  );
  if (call.name === 'read_database') {
    const page = pageOf(db.children, call.args.offset, 25);
    return {
      title: db.props.title.toString(),
      views: db.props.views.map(view => ({
        id: view.id,
        name: view.name,
        mode: view.mode,
      })),
      columns: columns.map(c => ({
        id: c.id,
        name: c.name,
        type: c.type,
        options: options(c),
      })),
      nextOffset: page.nextOffset,
      rows: page.results.map(row => ({
        rowId: row.id,
        title: row.text?.toString(),
        values: columns.map(c =>
          displayValue(c, source.cellValueGet(row.id, c.id))
        ),
      })),
    };
  }
  if (source.readonly$.value) throw new McpError('Read-only database.');
  if (call.name === 'add_database_column')
    return { columnId: addField(source, prepareField(call.args.column)) };
  if (
    call.name === 'rename_database_column' ||
    call.name === 'delete_database_column' ||
    call.name === 'add_database_option'
  ) {
    const { columnId, expectedName } = call.args;
    const c = columns.find(c => c.id === columnId && c.name === expectedName);
    if (!c) throw new McpError('Property is missing or renamed.');
    if (call.name === 'delete_database_column') {
      if (hasDatabaseAuthority(db, { columnId }))
        throw new McpError(
          'Release source-of-truth fields before deleting this column.'
        );
      source.propertyDelete(columnId);
    } else if (call.name === 'rename_database_column')
      source.propertyNameSet(columnId, call.args.name);
    else {
      const name = call.args.name;
      if (
        !['select', 'multi-select'].includes(c.type) ||
        options(c).some(o => o.value === name)
      )
        throw new McpError('Choose a new option for a select property.');
      if (hasDatabaseAuthority(db, { columnId }))
        throw new McpError(
          'Release source-of-truth fields before changing these options.'
        );
      source.propertyDataSet(columnId, {
        ...c.data,
        options: [...options(c), ...makeOptions([name])],
      });
    }
    return { columnId };
  }
  if (call.name === 'add_database_row')
    return {
      rowId: addRow(
        db,
        source,
        columns.map(c => c.id),
        prepare(call.args, columns)
      ),
    };
  const { rowId } = call.args;
  const row = db.children.find(r => r.id === rowId);
  if (!row) throw new McpError('Unknown row in this database.');
  if (call.name === 'delete_database_row') {
    if (row.children.length || row.text?.toString() !== call.args.expectedTitle)
      throw new McpError('Row changed or contains nested content.');
    if (hasDatabaseAuthority(db, { rowId }))
      throw new McpError(
        'Release source-of-truth fields before deleting this row.'
      );
    // The native operation also clears the row’s stored cells.
    source.rowDelete([rowId]);
    return { removed: rowId };
  }
  const { columnId, value } = call.args;
  if (columnId === 'title' && row.text) {
    if (
      !captureDatabaseTitle(db, rowId, () => !source.readonly$.value).write(
        String(value)
      )
    )
      throw new McpError('Database row changed or is read-only.');
  } else {
    const c = columns.find(c => c.id === columnId);
    if (!c) throw new McpError('Unknown column.');
    let converted: unknown = convert(c, value);
    if (converted === null) {
      if (c.type === 'checkbox') converted = false;
      else if (c.type === 'progress') converted = 0;
      else if (c.type === 'multi-select') converted = [];
      else if (c.type === 'rich-text' || c.type === 'link') converted = '';
    }
    if (
      !captureDatabaseProperty(
        db,
        rowId,
        c.id,
        () => !source.readonly$.value,
        'database',
        source
      ).write(converted)
    )
      throw new McpError(
        'Database cell changed, is read-only, or contains an invalid value.'
      );
  }
  return { rowId, columnId };
}

export function configureButton(
  store: Store,
  call: Call<'create_button' | 'update_button'>
) {
  const result = buttonSchema.safeParse(call.args);
  if (!result.success) throw new McpError('Invalid button actions.');
  const config = result.data;
  // Resolve database and row references on the current page without executing.
  try {
    describe(config.actions, databases(store));
  } catch {
    throw new McpError('Invalid target for this button.');
  }
  if (call.name === 'create_button') {
    return {
      blockId: store.addBlock(
        buttonFlavour,
        { config },
        container(store, call.args.parentId)
      ),
    };
  }
  const block = requireBlock(
    store,
    call.args.blockId,
    buttonFlavour
  ) as ButtonModel;
  store.updateBlock(block, { config });
  return { blockId: block.id };
}

export async function linkedView(
  access: Access,
  call: Call<'create_view' | 'update_view'>
) {
  const {
    docId,
    sourceDocId,
    sourceBlockId,
    layout,
    filter = '',
    order = 'original',
    tiles,
    ganttFields,
  } = call.args;
  const kind = layout === 'sync' ? 'sync' : 'database';
  if (ganttFields && !isScheduleLayout(layout))
    throw new McpError('Schedule fields require Gantt, calendar or Kanban.');
  if (tiles && layout !== 'dashboard')
    throw new McpError('Only a dashboard accepts widgets.');
  // Check both pages independently. Persist the reference, never a copy of the source.
  return withPage(access, sourceDocId, source =>
    withPage(
      access,
      docId,
      store => {
        assertReadableNow(access, sourceDocId);
        if (sourceBlockId) {
          const model = requireBlock(source, sourceBlockId);
          if (
            !accepts(model, kind) &&
            !(
              (layout === 'dashboard' || isScheduleLayout(layout)) &&
              model.flavour === 'affine:table'
            )
          )
            throw new McpError('Unsupported source block.');
        } else if (
          (layout !== 'dashboard' && !isScheduleLayout(layout)) ||
          !hasSpreadsheetCells(source)
        )
          throw new McpError('Choose a source block or a populated sheet.');
        const props: LinkedProps = {
          kind,
          layout: layout === 'sync' ? 'table' : layout,
          filter,
          order,
          source: {
            workspaceId: store.workspace.id,
            docId: sourceDocId,
            blockId: sourceBlockId ?? '',
            ...(!sourceBlockId ? { sheet: true } : {}),
          },
          ganttFields: ganttFields ?? null,
          tiles:
            tiles?.map(tile => ({
              ...tile,
              id: nanoid(),
              group: tile.group ?? tile.field,
              color: tile.color ?? 'blue',
              wide: tile.wide ?? false,
            })) ?? null,
        };
        if (call.name === 'create_view')
          return {
            blockId: store.addBlock(
              linkedDataFlavour,
              props,
              container(store, call.args.parentId)
            ),
          };
        const block = requireBlock(
          store,
          call.args.blockId,
          linkedDataFlavour
        ) as LinkedDataModel;
        store.updateBlock(block, props);
        return { blockId: block.id };
      },
      true
    )
  );
}

export async function linkRows(
  access: Access,
  args: Args<'link_database_rows'>
) {
  const {
    docId,
    rowId,
    databaseId,
    columnId,
    targetDocId,
    targetDatabaseId,
    targetRowId,
    expectedText,
  } = args;
  return withPage(access, targetDocId, target =>
    withPage(
      access,
      docId,
      store => {
        assertReadableNow(access, targetDocId);
        const ref = requireBlock(target, targetDatabaseId, 'affine:database');
        if (!ref.children.some(row => row.id === targetRowId))
          throw new McpError('Target row missing.');
        const db = requireBlock(
          store,
          databaseId,
          'affine:database'
        ) as DatabaseBlockModel;
        if (
          !db.children.some(row => row.id === rowId) ||
          !db.props.columns.some(
            c => c.id === columnId && c.type === 'rich-text'
          )
        )
          throw new McpError('Choose a rich-text property.');
        const data = new DatabaseBlockDataSource(db);
        const current = data.cellValueGet(rowId, columnId);
        if (
          data.readonly$.value ||
          (current?.toString() ?? '') !== expectedText
        )
          throw new McpError('Read the property again.');
        if (!current) data.cellValueChange(rowId, columnId, new Text());
        const text = data.cellValueGet(rowId, columnId);
        if (!(text instanceof Text)) throw new McpError('Unsupported field.');
        text.insert(' ', text.length, {
          reference: {
            type: 'LinkedPage',
            pageId: targetDocId,
            params: { blockIds: [targetRowId] },
          },
        });
        return { rowId, columnId, targetDocId, targetRowId };
      },
      true
    )
  );
}

export async function buttonTool(
  access: Access,
  call: Call<'run_button' | 'schedule_button'>
) {
  const { docId, blockId, expectedName } = call.args;
  const session = access.session;
  if (!session) throw new McpError('Session ended.');
  let original: string | undefined;
  const run = async (
    preview: boolean,
    scheduled = false,
    active = () => true
  ) => {
    // Scheduled actions get a fresh per-run deadline and the same session's live grants.
    const deadline = Date.now() + 15000;
    const check = () => {
      if (!scheduled) access.check(true);
      const grants = access.grants?.();
      if (!grants?.create || !grants.edit || !active() || Date.now() > deadline)
        throw new McpError('Button execution requires creation and editing.');
    };
    check();
    const create = await access.guard.can('Workspace_CreateDoc');
    return withPage(
      { ...access, check },
      docId,
      (store, page) => {
        const button = requireBlock(
          store,
          blockId,
          buttonFlavour
        ) as ButtonModel;
        const config = buttonSchema.parse(button.props.config);
        if (
          config.name !== expectedName ||
          (original && JSON.stringify(config) !== original)
        )
          throw new McpError('Button changed.');
        original = JSON.stringify(config);
        const now = new Date();
        const actions = resolveActions(config, {
          date: now.toLocaleDateString(),
          time: now.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          page,
        });
        const createsPage = actions.some(a => a.kind === 'pageAction');
        if (
          (createsPage && !create) ||
          !hasLiveButtonPermissions(access, docId, createsPage)
        )
          throw new McpError('Button permission changed.', 'FORBIDDEN');
        const sources = databases(store);
        describe(actions, sources);
        check();
        if (!hasLiveButtonPermissions(access, docId, createsPage))
          throw new McpError('Button permission changed.', 'FORBIDDEN');
        if (preview) return;
        const pages = runActions(button, access.docs, actions, sources);
        if (scheduled)
          session.record({
            name: 'run_button',
            args: { docId, blockId, expectedName },
          });
        return { pages, actions: actions.length };
      },
      true
    );
  };
  if (call.name === 'run_button') return run(false);
  await run(true);
  access.check(true);
  const info = session.schedule(call.args, async () => {
    await run(false, true, () => session.schedules().includes(info));
  });
  return info;
}
