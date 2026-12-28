import { signal } from '@preact/signals-core';
import { Subject } from 'rxjs';
import * as Y from 'yjs';

import type { Store } from '../../model';
import { StoreExtension } from '../store-extension';

// Some rich-text components access this manager directly instead of
// Store.undo(), so the guard belongs at the manager entry point itself.
class GuardedUndoManager extends Y.UndoManager {
  constructor(
    scope: ConstructorParameters<typeof Y.UndoManager>[0],
    options: ConstructorParameters<typeof Y.UndoManager>[1],
    private readonly allow: () => boolean
  ) {
    super(scope, options);
  }

  override canUndo() {
    return this.allow() && super.canUndo();
  }

  override canRedo() {
    return this.allow() && super.canRedo();
  }

  override undo() {
    return this.allow() ? super.undo() : null;
  }

  override redo() {
    return this.allow() ? super.redo() : null;
  }
}

export class HistoryExtension extends StoreExtension {
  static override readonly key = 'history';

  private readonly _history!: Y.UndoManager;

  private readonly _canRedo = signal(false);

  private readonly _canUndo = signal(false);

  readonly onUpdated = new Subject<void>();

  constructor(store: Store) {
    super(store);

    this._history = new GuardedUndoManager(
      [this.store.doc.yBlocks],
      {
        trackedOrigins: new Set([this.store.doc.spaceDoc.clientID]),
      },
      () =>
        !this.store.readonly && !this.store.checkMutation({ kind: 'history' })
    );
  }

  private readonly _updateCanUndoRedoSignals = () => {
    const canRedo = this._history.canRedo();
    const canUndo = this._history.canUndo();
    if (this._canRedo.peek() !== canRedo) {
      this._canRedo.value = canRedo;
    }
    if (this._canUndo.peek() !== canUndo) {
      this._canUndo.value = canUndo;
    }
  };

  get canRedo() {
    return this._canRedo.peek();
  }

  get canUndo() {
    return this._canUndo.peek();
  }

  get canRedo$() {
    return this._canRedo;
  }

  get canUndo$() {
    return this._canUndo;
  }

  get undoManager() {
    return this._history;
  }

  override loaded() {
    this._updateCanUndoRedoSignals();
    this._history.on('stack-cleared', this._historyObserver);
    this._history.on('stack-item-added', this._historyObserver);
    this._history.on('stack-item-popped', this._historyObserver);
    this._history.on('stack-item-updated', this._historyObserver);
    this.store.spaceDoc.on('afterTransaction', this._updateCanUndoRedoSignals);
  }

  private readonly _historyObserver = () => {
    this._updateCanUndoRedoSignals();
    this.onUpdated.next();
  };

  override disposed() {
    super.disposed();
    this._history.off('stack-cleared', this._historyObserver);
    this._history.off('stack-item-added', this._historyObserver);
    this._history.off('stack-item-popped', this._historyObserver);
    this._history.off('stack-item-updated', this._historyObserver);
    this.store.spaceDoc.off('afterTransaction', this._updateCanUndoRedoSignals);
    this.onUpdated.complete();
  }
}
