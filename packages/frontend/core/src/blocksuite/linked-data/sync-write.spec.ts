// @vitest-environment happy-dom
import 'fake-indexeddb/auto';

import { getStoreManager } from '@affine/core/blocksuite/manager/store';
import { TableDataManager } from '@blocksuite/affine/blocks/table';
import {
  assignNativeSourceLock,
  assignNativeSourceWriter,
  assignTodoAuthority,
  hasNativeSourceDocumentAuthority,
  hasTodoDocumentAuthority,
  type ListBlockModel,
  nativeSourceLocked,
  nativeSourceWriter,
  nativeTodoWriter,
  type TableBlockModel,
  todoCheckedAuthority,
  todoCheckedWritable,
  todoViewWriter,
  writeTodoChecked,
} from '@blocksuite/affine/model';
import { Text } from '@blocksuite/affine/store';
import { TestWorkspace } from '@blocksuite/affine/store/test';
import { render } from 'lit';
import { describe, expect, it, vi } from 'vitest';

import { tableChartData } from '../chart/table-source';
import { renderSync } from './content';
import { scheduleTable } from './gantt-source';
import { commitLiveInput, syncLiveInput } from './sync-input';
import {
  captureSyncCell,
  captureSyncText,
  captureTodoChecked,
} from './sync-write';

const extensions = getStoreManager().config.init().value.get('store');
function fixture() {
  const workspace = new TestWorkspace({ id: 'test' });
  workspace.meta.initialize();
  const store = workspace.createDoc('source').getStore({ extensions });
  store.load();
  const root = store.addBlock('affine:page', { title: new Text('Source') });
  const note = store.addBlock('affine:note', {}, root);
  return { store, note };
}

describe('canonical synced block edits', () => {
  it('mutates native paragraph text minimally, with native undo and stale identity protection', () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:paragraph',
      { text: new Text('Before!') },
      note
    );
    const block = store.getModelById(id)!;
    block.text!.format(0, 1, { bold: true });
    const edit = captureSyncText(block, () => true);
    expect(edit.write('Before!', 'Before?')).toBe(true);
    expect(block.text!.toString()).toBe('Before?');
    expect(block.text!.toDelta()[0].attributes?.bold).toBe(true);
    store.undo();
    expect(block.text!.toString()).toBe('Before!');
    store.updateBlock(block, { text: new Text('Before!') });
    expect(edit.write('Before!', 'Wrong source')).toBe(false);
    expect(captureSyncText(block, () => true).identity).not.toBe(edit.identity);
  });

  it('writes native table cell from synced or schedule view, rejects replacement and row removal', () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:table',
      {
        rows: {
          header: { rowId: 'header', order: 'a' },
          task: { rowId: 'task', order: 'b' },
        },
        columns: { duration: { columnId: 'duration', order: 'a' } },
        cells: {
          'header:duration': { text: new Text('Duration') },
          'task:duration': { text: new Text('2') },
        },
      },
      note
    );
    const table = store.getModelById(id) as TableBlockModel;
    const edit = captureSyncCell(table, 'task', 'duration', () => true);
    expect(edit.write('2', '3')).toBe(true);
    const schedule = scheduleTable(table, () => true);
    expect(schedule.write?.('task', 'duration', '3', '7')).toBe(true);
    expect(table.props.cells['task:duration'].text.toString()).toBe('7');
    expect(schedule.write?.('task', 'duration', '3', '9')).toBe(false);
    table.props.cells['task:duration'] = { text: new Text('7') };
    expect(schedule.write?.('task', 'duration', '7', '9')).toBe(false);
    const latest = captureSyncCell(table, 'task', 'duration', () => true);
    delete table.props.rows.task;
    expect(latest.write('7', '9')).toBe(false);
  });

  it('protects todo check from late permission and value change', () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:list',
      { type: 'todo', checked: false, text: new Text('Task') },
      note
    );
    const list = store.getModelById(id) as ListBlockModel;
    let allowed = true;
    const edit = captureTodoChecked(list, () => allowed);
    allowed = false;
    expect(edit.write(true)).toBe(false);
    allowed = true;
    expect(edit.write(true)).toBe(true);
    expect(list.props.checked).toBe(true);
    expect(edit.write(false)).toBe(false);
    store.undo();
    expect(list.props.checked).toBe(false);
  });
});

describe('local exclusive task completion', () => {
  function todoFixture() {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:list',
      { type: 'todo', checked: false, text: new Text('Task') },
      note
    );
    return { store, note, list: store.getModelById(id) as ListBlockModel };
  }
  it('restricts checked only to the selected placement and supports source recovery', () => {
    const { store, note, list } = todoFixture();
    const writer = todoViewWriter('destination', 'alias');
    const alias = captureTodoChecked(list, () => true, writer);
    const another = captureTodoChecked(
      list,
      () => true,
      todoViewWriter('other', 'alias')
    );
    expect(alias.toggleAuthority()).toBe(true);
    expect(todoCheckedAuthority(list)).toBe(writer);
    expect(todoCheckedWritable(list)).toBe(false);
    expect(writeTodoChecked(list, false, true)).toBe(false);
    expect(() => store.updateBlock(list, { checked: true })).toThrow();
    expect(another.write(true)).toBe(false);
    expect(another.toggleAuthority()).toBe(false); // stale authority capture
    expect(alias.write(true)).toBe(true);
    expect(list.props.checked).toBe(true);
    list.text!.replace(0, list.text!.length, 'Renamed task');
    expect(list.text!.toString()).toBe('Renamed task');
    expect(() => store.updateBlock(list, { type: 'bulleted' })).toThrow();
    expect(() => store.deleteBlock(note)).toThrow();
    expect(store.history.undoManager.canUndo()).toBe(false);
    expect(store.history.undoManager.undo()).toBeNull();
    expect(store.checkMutation({ kind: 'restore' })).toBeTruthy();
    expect(hasTodoDocumentAuthority(store.spaceDoc)).toBe(true);
    expect(assignTodoAuthority(list, writer, null)).toBe(true);
    expect(todoCheckedWritable(list)).toBe(true);
    expect(hasTodoDocumentAuthority(store.spaceDoc)).toBe(false);
    expect(writeTodoChecked(list, true, false)).toBe(true);
    expect(assignTodoAuthority(list, undefined, nativeTodoWriter)).toBe(true);
    expect(captureTodoChecked(list, () => true, writer).write(true)).toBe(
      false
    );
  });

  it('renders projected lock ownership, transfers and releases only after fresh auth', async () => {
    const { list } = todoFixture();
    const writer = todoViewWriter('destination', 'alias');
    const root = document.createElement('div');
    document.body.append(root);
    try {
      const authorize = vi.fn(() => Promise.resolve(true));
      expect(assignTodoAuthority(list, undefined, nativeTodoWriter)).toBe(true);
      render(
        renderSync(list, () => true, authorize, writer, true),
        root
      );
      const input = root.querySelector<HTMLInputElement>(
        'input[type="checkbox"]'
      )!;
      const button = root.querySelector('button')!;
      expect(input.disabled).toBe(true);
      button.click();
      await vi.waitFor(() => expect(todoCheckedAuthority(list)).toBe(writer));
      render(
        renderSync(list, () => true, authorize, writer, true),
        root
      );
      expect(input.disabled).toBe(false);
      expect(button.getAttribute('aria-pressed')).toBe('true');
      button.click();
      await vi.waitFor(() =>
        expect(todoCheckedAuthority(list)).toBeUndefined()
      );
      expect(authorize).toHaveBeenCalledTimes(2);
      // No exclusive control in shared/unsupported mode.
      render(
        renderSync(list, () => true, authorize, writer, false),
        root
      );
      expect(root.querySelector('button')).toBeNull();
    } finally {
      render(null, root);
      root.remove();
    }
  });
});

describe('native-only text and simple-table authority', () => {
  it('keeps the original text editable, locks every alias, and recovers explicitly', async () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:paragraph',
      { text: new Text('Original') },
      note
    );
    const source = store.getModelById(id)!;
    const root = document.createElement('div');
    document.body.append(root);
    try {
      const edit = captureSyncText(source, () => true);
      const another = captureSyncText(source, () => true);
      render(
        renderSync(
          source,
          () => true,
          () => Promise.resolve(true),
          'alias',
          true
        ),
        root
      );
      const field = root.querySelector('textarea')!;
      root.querySelector('button')!.click();
      await vi.waitFor(() =>
        expect(nativeSourceLocked(source, { kind: 'text' })).toBe(true)
      );
      expect(edit.write('Original', 'Alias')).toBe(false);
      expect(another.toggleNativeLock()).toBe(false); // stale lock state
      render(
        renderSync(
          source,
          () => true,
          () => Promise.resolve(true),
          'alias',
          true
        ),
        root
      );
      expect(field.readOnly).toBe(true);
      source.text!.replace(0, source.text!.length, 'Native edit');
      render(
        renderSync(
          source,
          () => true,
          () => Promise.resolve(true),
          'alias',
          true
        ),
        root
      );
      expect(field.value).toBe('Native edit');
      expect(
        store.checkMutation({ kind: 'delete', blockId: note })
      ).toBeTruthy();
      expect(hasNativeSourceDocumentAuthority(store.spaceDoc)).toBe(true);
      expect(
        assignNativeSourceLock(
          source,
          { kind: 'text' },
          source.text!.yText,
          true,
          false
        )
      ).toBe(true);
      expect(hasNativeSourceDocumentAuthority(store.spaceDoc)).toBe(false);
      expect(
        captureSyncText(source, () => true).write('Native edit', 'Shared edit')
      ).toBe(true);
    } finally {
      render(null, root);
      root.remove();
    }
  });

  it('guards precisely one native simple-table cell across synced, schedule and chart projections with fresh chart authorization', async () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:table',
      {
        rows: {
          header: { rowId: 'header', order: 'a' },
          task: { rowId: 'task', order: 'b' },
        },
        columns: {
          title: { columnId: 'title', order: 'a' },
          duration: { columnId: 'duration', order: 'b' },
        },
        cells: {
          'header:title': { text: new Text('Task') },
          'header:duration': { text: new Text('Duration') },
          'task:title': { text: new Text('A') },
          'task:duration': { text: new Text('2') },
        },
      },
      note
    );
    const table = store.getModelById(id) as TableBlockModel;
    const cell = captureSyncCell(table, 'task', 'duration', () => true);
    const options = {
      sourceId: id,
      title: 'Tasks',
      type: 'bar' as const,
      category: 'title',
      measure: 'duration',
      aggregation: 'sum' as const,
      header: true,
    };
    const permission = vi.fn(() => Promise.resolve(false));
    const placement = {
      writer: 'chart',
      current: () => true,
      authorize: permission,
    };
    const chart = tableChartData(store, options, placement)!;
    const chartCell = chart.rows[0].cells.find(
      (_, index) => chart.columns[index] === 'Duration'
    )!;
    expect(await chartCell.write?.('8')).toBe(false);
    expect(permission).toHaveBeenCalledOnce();
    const deferred = Promise.withResolvers<boolean>();
    const pendingChart = tableChartData(store, options, {
      ...placement,
      authorize: () => deferred.promise,
    })!;
    const pendingCell = pendingChart.rows[0].cells.find(
      (_, index) => pendingChart.columns[index] === 'Duration'
    )!;
    const pending = pendingCell.write?.('9');
    expect(cell.toggleNativeLock()).toBe(true);
    deferred.resolve(true);
    expect(await pending).toBe(false);
    expect(table.props.cells['task:duration'].text.toString()).toBe('2');
    expect(cell.write('2', '3')).toBe(false);
    expect(
      scheduleTable(table, () => true).canWrite?.('task', 'duration')
    ).toBe(false);
    const lockedChart = tableChartData(store, options, placement)!;
    expect(
      lockedChart.rows[0].cells.find(
        (_, index) => lockedChart.columns[index] === 'Duration'
      )?.write
    ).toBeUndefined();
    expect(
      captureSyncCell(table, 'task', 'title', () => true).write('A', 'B')
    ).toBe(true);
    table.props.cells['task:duration'].text.replace(0, 1, '4');
    expect(table.props.cells['task:duration'].text.toString()).toBe('4');
    const manager = new TableDataManager(table);
    manager.deleteRow('task');
    manager.deleteColumn('duration');
    expect(table.props.rows.task).toBeTruthy();
    expect(table.props.columns.duration).toBeTruthy();
    expect(
      captureSyncCell(table, 'task', 'duration', () => true).toggleNativeLock()
    ).toBe(true);
    const allowedChart = tableChartData(store, options, {
      ...placement,
      authorize: () => Promise.resolve(true),
    })!;
    const allowed = allowedChart.rows[0].cells.find(
      (_, index) => allowedChart.columns[index] === 'Duration'
    )!;
    expect(await allowed.write?.('6')).toBe(true);
    expect(table.props.cells['task:duration'].text.toString()).toBe('6');
    // Same visible string, different native Y.Text. Old captured chart must reject.
    const staleChart = tableChartData(store, options, {
      ...placement,
      authorize: () => Promise.resolve(true),
    })!;
    table.props.cells['task:duration'] = { text: new Text('6') };
    expect(
      await staleChart.rows[0].cells
        .find((_, index) => staleChart.columns[index] === 'Duration')
        ?.write?.('7')
    ).toBe(false);
  });
});

describe('projected live drafts', () => {
  it('renders a native synced paragraph and commits immediate typing through authorization', async () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:paragraph',
      { text: new Text('Initial') },
      note
    );
    const block = store.getModelById(id)!;
    const root = document.createElement('div');
    document.body.append(root);
    try {
      const auth = Promise.withResolvers<boolean>();
      const authorize = vi.fn(() => auth.promise);
      render(
        renderSync(block, () => true, authorize),
        root
      );
      const input = root.querySelector('textarea')!;
      expect(input.value).toBe('Initial');
      input.value = 'Changed';
      input.dispatchEvent(new Event('input'));
      expect(block.text!.toString()).toBe('Initial');
      render(
        renderSync(block, () => true, authorize),
        root
      );
      expect(input.value).toBe('Changed');
      auth.resolve(true);
      await vi.waitFor(() => expect(block.text!.toString()).toBe('Changed'));
      expect(authorize).toHaveBeenCalledOnce();
      render(
        renderSync(
          block,
          () => true,
          () => Promise.resolve(true)
        ),
        root
      );
      expect(input.value).toBe('Changed');
      block.text!.replace(0, block.text!.length, 'Native edit');
      render(
        renderSync(
          block,
          () => true,
          () => Promise.resolve(true)
        ),
        root
      );
      expect(input.value).toBe('Native edit');
    } finally {
      render(null, root);
      root.remove();
    }
  });

  it('keeps the freshly authorized native todo value after a concurrent checkbox change', async () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:list',
      { type: 'todo', checked: false, text: new Text('Task') },
      note
    );
    const list = store.getModelById(id) as ListBlockModel;
    const root = document.createElement('div');
    document.body.append(root);
    try {
      const auth = Promise.withResolvers<boolean>();
      render(
        renderSync(
          list,
          () => true,
          () => auth.promise
        ),
        root
      );
      const input = root.querySelector<HTMLInputElement>(
        'input[type="checkbox"]'
      )!;
      input.checked = true;
      input.dispatchEvent(new Event('change'));
      expect(input.disabled).toBe(true);
      store.updateBlock(list, { checked: true });
      auth.resolve(true);
      await vi.waitFor(() => expect(input.disabled).toBe(false));
      expect(input.checked).toBe(true);
      expect(list.props.checked).toBe(true);
    } finally {
      render(null, root);
      root.remove();
    }
  });

  it('restores fresh authorized canonical text after a concurrent edit, never the old draft', async () => {
    const input = { value: '', isConnected: true };
    syncLiveInput(input, 'same', 'before');
    input.value = 'draft';
    await commitLiveInput(
      input,
      'same',
      () => Promise.resolve(true),
      () => false,
      vi.fn(),
      () => 'new canonical'
    );
    expect(input.value).toBe('new canonical');
  });

  it('coalesces typing while authorizing, preserving draft through reactive rerender', async () => {
    const input = { value: '', isConnected: true };
    syncLiveInput(input, 'source', 'A');
    input.value = 'AB';
    const auth = Promise.withResolvers<boolean>();
    const write = vi.fn(() => true);
    const pending = commitLiveInput(
      input,
      'source',
      () => auth.promise,
      write,
      vi.fn()
    );
    input.value = 'ABC';
    syncLiveInput(input, 'source', 'A');
    expect(input.value).toBe('ABC');
    await commitLiveInput(input, 'source', () => auth.promise, write, vi.fn());
    auth.resolve(true);
    await pending;
    expect(write).toHaveBeenCalledExactlyOnceWith('A', 'ABC');
  });

  it('discard stale content on denial and never writes after replacement', async () => {
    const input = { value: '', isConnected: true };
    const write = vi.fn(() => true);
    const auth = Promise.withResolvers<boolean>();
    syncLiveInput(input, 'first', 'secret');
    input.value = 'secret draft';
    const pending = commitLiveInput(
      input,
      'first',
      () => auth.promise,
      write,
      vi.fn()
    );
    auth.resolve(false);
    await pending;
    expect(input.value).toBe('');
    expect(write).not.toHaveBeenCalled();
    syncLiveInput(input, 'first', 'secret');
    input.value = 'new draft';
    const replacement = Promise.withResolvers<boolean>();
    const old = commitLiveInput(
      input,
      'first',
      () => replacement.promise,
      write,
      vi.fn()
    );
    syncLiveInput(input, 'other', 'new source');
    replacement.resolve(true);
    await old;
    expect(input.value).toBe('new source');
    expect(write).not.toHaveBeenCalled();
  });
});

describe('plain paragraph delegated authority foundation', () => {
  it('guards exact text identity, updates, native commands and alias CAS while permitting owner recovery', () => {
    const { store, note } = fixture();
    const id = store.addBlock(
      'affine:paragraph',
      { text: new Text('Original') },
      note
    );
    const neighborId = store.addBlock(
      'affine:paragraph',
      { text: new Text('Neighbor') },
      note
    );
    const block = store.getModelById(id)!;
    const neighbor = store.getModelById(neighborId)!;
    const writer = JSON.stringify(['destination', 'linked']);
    const otherWriter = JSON.stringify(['destination', 'other']);
    const edit = captureSyncText(block, () => true, writer);
    const other = captureSyncText(block, () => true, otherWriter);
    expect(edit.aliasEligible).toBe(true);
    expect(edit.toggleAliasLock()).toBe(true);
    expect(nativeSourceWriter(block, { kind: 'text' })).toBe(writer);
    expect(other.write('Original', 'wrong')).toBe(false);
    expect(() => block.text!.insert('!', 0)).toThrow();
    expect(() => block.text!.replace(0, 8, 'bad')).toThrow();
    expect(() => block.text!.split(8)).toThrow();
    expect(() => block.text!.format(0, 8, { bold: true })).toThrow();
    expect(() =>
      store.updateBlock(block, { text: new Text('replacement') })
    ).toThrow();
    expect(store.checkMutation({ kind: 'delete', blockId: note })).toBeTruthy();
    expect(
      store.checkMutation({ kind: 'add', parentId: id, children: [] })
    ).toBeTruthy();
    expect(store.checkMutation({ kind: 'history' })).toBeTruthy();
    expect(neighbor.text!.toString()).toBe('Neighbor');
    expect(edit.write('Original', 'New')).toBe(true);
    expect(edit.write('Original', 'Stale')).toBe(false);
    expect(
      captureSyncText(block, () => false, writer).write('New', 'Denied')
    ).toBe(false);
    expect(
      assignNativeSourceWriter(
        block,
        { kind: 'text' },
        block.text!.yText,
        writer,
        undefined
      )
    ).toBe(true);
    block.text!.insert('!', 3);
    expect(block.text!.toString()).toBe('New!');
  });
});
