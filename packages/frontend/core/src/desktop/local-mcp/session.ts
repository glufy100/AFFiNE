import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { LocalMcpCall } from '@affine/electron-api';
import type { Store } from '@blocksuite/affine/store';
import { nanoid } from 'nanoid';
import { UndoManager } from 'yjs';

import { type Access, type Args, type Call, McpError } from './access';

type Entry = {
  changeId: string;
  tool: LocalMcpCall['name'];
  docId?: string;
  at: number;
  undoable: boolean;
};
type Group = {
  undo: (access: Access, changeId: string) => Promise<unknown>;
  dispose: () => void;
};
type Schedule = Args<'schedule_button'> & { scheduleId: string; next: number };

// No notes, credentials or file contents are persisted to an audit log.
export class SessionLog {
  readonly entries: Entry[] = [];
  private readonly managers = new Map<
    string,
    { manager: UndoManager; release: () => void; stop: () => void } | Group
  >();
  private readonly timers = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; info: Schedule }
  >();
  private closed = false;

  record(call: LocalMcpCall) {
    const item = {
      changeId: nanoid(),
      tool: call.name,
      docId: 'docId' in call.args ? call.args.docId : undefined,
      at: Date.now(),
      undoable: false,
    };
    if (!this.closed) this.entries.unshift(item);
    if (this.entries.length > 50) {
      const old = this.entries.pop();
      if (old) this.forget(old);
    }
    return item;
  }

  private forget(item: Entry) {
    item.undoable = false;
    const pending = this.managers.get(item.changeId);
    if (!pending) return;
    if ('dispose' in pending) pending.dispose();
    else {
      pending.stop();
      pending.manager.destroy();
      pending.release();
    }
    this.managers.delete(item.changeId);
  }

  private trim() {
    if (this.managers.size <= 8) return;
    const oldest = this.entries.find(
      e => e.changeId === this.managers.keys().next().value
    );
    if (oldest) this.forget(oldest);
  }

  rememberGroup(
    call: Call<'batch_documents' | 'change_cell_representation'>,
    docId: string,
    group: Group
  ) {
    if (this.closed) throw new McpError('Session ended.', 'SESSION_CLOSED');
    const entry = this.record(call);
    entry.docId = docId;
    entry.undoable = true;
    this.managers.set(entry.changeId, group);
    this.trim();
    return entry.changeId;
  }

  group(docId: string, changeId: string) {
    const entry = this.entries.find(
      e => e.changeId === changeId && e.docId === docId
    );
    if (
      entry?.tool !== 'batch_documents' &&
      entry?.tool !== 'change_cell_representation'
    )
      return;
    const pending = this.managers.get(changeId);
    if (!pending || !('dispose' in pending))
      throw new McpError(
        'Change expired, reverted or superseded.',
        'REVISION_CONFLICT'
      );
    return pending;
  }

  expire(changeId: string) {
    const entry = this.entries.find(e => e.changeId === changeId);
    if (entry) this.forget(entry);
  }

  // Capture synchronous edits only, and never undo a later manual or remote edit.
  capture<T>(
    store: Store,
    call: LocalMcpCall,
    retain: () => () => void,
    run: () => T,
    onRecorded?: (changeId: string) => void
  ) {
    if (
      (call.name === 'layout_canvas' &&
        (call.args.mode === 'inspect' || call.args.preview !== false)) ||
      ((call.name === 'batch_canvas' || call.name === 'bind_canvas_label') &&
        call.args.preview !== false)
    )
      return run();
    // Creating an undo scope would materialize a sheet on an empty page.
    if (
      call.name === 'batch_spreadsheet' &&
      (call.args.preview !== false || !call.args.expectedRevision)
    )
      return run();
    const doc = store.spaceDoc;
    const historyBlocked = store.checkMutation?.({ kind: 'history' });
    if (historyBlocked) {
      // Batch rollback uses a whole-document UndoManager; reject before
      // starting instead of leaving partially applied writes on failure.
      if (['batch_canvas', 'batch_blocks', 'layout_canvas'].includes(call.name))
        throw new McpError(historyBlocked, 'CELL_LOCKED');
      const result = run();
      this.record(call);
      return result;
    }
    let recording = true;
    const sheet =
      doc.share.has(spreadsheetKey) ||
      [
        'import_csv',
        'import_xlsx',
        'write_cells',
        'batch_spreadsheet',
        'bind_canvas_label',
        'reference_chart',
      ].includes(call.name) ||
      (call.name === 'create_chart' && call.args.placement === 'spreadsheet');
    const manager = new UndoManager(
      [store.doc.yBlocks, ...(sheet ? [spreadsheetMap(doc)] : [])],
      {
        trackedOrigins: new Set([doc.clientID, null]),
        captureTransaction: () => recording,
        captureTimeout: 60000,
      }
    );
    try {
      return run();
    } catch (error) {
      // Yjs transactions group notifications but do not roll back exceptions.
      // Undo only writes captured during this synchronous batch.
      if (
        call.name === 'batch_canvas' ||
        call.name === 'batch_blocks' ||
        call.name === 'layout_canvas'
      ) {
        recording = false;
        if (store.checkMutation?.({ kind: 'history' }))
          throw new McpError(
            'The source-of-truth policy changed during this edit. Inspect the page before retrying.',
            'PARTIAL_COMMIT'
          );
        while (manager.undoStack.length && manager.undo()) {
          // A single batch normally produces only one stack item.
        }
      }
      throw error;
    } finally {
      recording = false;
      if (manager.undoStack.length === 1 && !this.closed) {
        const item = this.record(call);
        item.undoable = true;
        onRecorded?.(item.changeId);
        const stop = () => this.forget(item);
        doc.on('update', stop);
        this.managers.set(item.changeId, {
          manager,
          release: retain(),
          stop: () => doc.off('update', stop),
        });
        this.trim();
      } else manager.destroy();
    }
  }

  undo(store: Store, changeId: string) {
    const reason = store.checkMutation?.({ kind: 'history' });
    if (reason) throw new McpError(reason, 'CELL_LOCKED');
    const entry = this.entries.find(
      e => e.changeId === changeId && e.docId === store.id
    );
    const pending = this.managers.get(changeId);
    if (
      !entry ||
      !pending ||
      !('manager' in pending) ||
      pending.manager.doc !== store.spaceDoc
    )
      throw new McpError('Change expired, already reverted or superseded.');
    pending.stop();
    try {
      if (!pending.manager.undo())
        throw new McpError('Cannot undo this change.');
      return { undone: changeId };
    } finally {
      this.forget(entry);
    }
  }

  schedule(args: Args<'schedule_button'>, run: () => Promise<void>) {
    if (this.closed || this.timers.size >= 10)
      throw new McpError('Maximum ten schedules per session.');
    const scheduleId = nanoid();
    const ms = args.minutes * 60000;
    const info = { ...args, scheduleId, next: Date.now() + ms };
    const tick = async () => {
      if (!this.timers.has(scheduleId)) return;
      try {
        await run();
      } catch {
        this.cancel(scheduleId);
        return;
      }
      if (--info.runs === 0 || !this.timers.has(scheduleId))
        this.cancel(scheduleId);
      else {
        info.next = Date.now() + ms;
        this.timers.set(scheduleId, {
          timer: setTimeout(() => void tick(), ms),
          info,
        });
      }
    };
    this.timers.set(scheduleId, {
      timer: setTimeout(() => void tick(), ms),
      info,
    });
    return info;
  }
  schedules() {
    return Array.from(this.timers.values(), s => s.info);
  }
  cancel(id: string) {
    const data = this.timers.get(id);
    if (data) clearTimeout(data.timer);
    return this.timers.delete(id);
  }
  reset() {
    for (const id of this.timers.keys()) this.cancel(id);
    for (const item of this.entries) this.forget(item);
  }
  close() {
    this.closed = true;
    this.reset();
    this.entries.length = 0;
  }
}
