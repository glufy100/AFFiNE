import { UndoManager } from 'yjs';

import type { SheetMap } from './model';

// Only interactive spreadsheet transactions participate. The document editor,
// other users, imports through MCP and the MCP session each own their history.
const userEdit = Symbol('spreadsheet edit');
const histories = new WeakMap<SheetMap, UndoManager>();
export function editSheet<T>(map: SheetMap, edit: () => T): T {
  if (!map.doc) return edit();
  if (!histories.has(map)) {
    histories.set(
      map,
      new UndoManager(map, {
        trackedOrigins: new Set([userEdit]),
        captureTimeout: 0,
      })
    );
  }
  return map.doc.transact(edit, userEdit);
}

export function bindSheetHistory(
  map: SheetMap,
  roots: HTMLElement[],
  canUndo = () => true
) {
  function inSheet(event: Event) {
    const path = event.composedPath();
    if (!roots.some(root => path.includes(root))) return false;
    const target = path[0];
    // Text fields keep native, character-level undo until their edit commits.
    return !(
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement && target.type !== 'checkbox') ||
      (target instanceof HTMLElement && target.isContentEditable)
    );
  }
  function apply(event: Event, redo: boolean) {
    event.preventDefault();
    event.stopPropagation();
    if (!canUndo()) return;
    const history = histories.get(map);
    if (redo) history?.redo();
    else history?.undo();
  }
  function onKey(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey))
      return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && !(event.ctrlKey && key === 'y')) return;
    if (inSheet(event)) apply(event, key === 'y' || event.shiftKey);
  }
  function onInput(event: InputEvent) {
    if (
      (event.inputType === 'historyUndo' ||
        event.inputType === 'historyRedo') &&
      inSheet(event)
    )
      apply(event, event.inputType === 'historyRedo');
  }
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('beforeinput', onInput, true);
  return () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('beforeinput', onInput, true);
  };
}
