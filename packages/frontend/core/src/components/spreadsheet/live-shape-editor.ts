import { I18n } from '@affine/i18n';

import { sheetButton } from './controls';
import {
  canWriteLiveCell,
  liveCellAuthority,
  onProjection,
  projections,
  toggleLiveCellAuthority,
  writeLiveCell,
} from './live-values';
import type { SheetMap } from './model';

/**
 * The shape label itself is a local projection. Edit the source cell, never
 * the hidden fallback text or the prefix/suffix of the representation.
 */
export function openLiveCellEditor(
  map: SheetMap,
  sourceDocId: string | undefined,
  cell: string,
  stillCurrent: () => boolean,
  view: string,
  readValue = () =>
    sourceDocId
      ? projections(map)?.sources.get(sourceDocId)?.(cell)
      : projections(map)?.cells.get(cell),
  validate = (_value: string) => true
) {
  const authority = () => liveCellAuthority(map, cell, view, sourceDocId);
  const canOpen = () => stillCurrent() && authority().editable;
  const canEdit = () =>
    canOpen() && canWriteLiveCell(map, cell, sourceDocId, view);
  if (!canOpen()) return false;
  let expected = readValue();
  if (expected === undefined) return false;

  const dialog = document.createElement('dialog');
  dialog.className = 'spreadsheet-chart-dialog';
  const title = I18n['com.affine.spreadsheet.edit-cell']({ address: cell });
  dialog.setAttribute('aria-label', title);
  const heading = document.createElement('h2');
  heading.textContent = title;
  const form = document.createElement('form');
  form.className = 'spreadsheet-chart-form';
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.value = expected;
  label.append(I18n['com.affine.spreadsheet.link.cell'](), input);
  const exclusive = document.createElement('input');
  exclusive.type = 'checkbox';
  const exclusiveLabel = document.createElement('label');
  exclusiveLabel.append(
    I18n['com.affine.spreadsheet.source-exclusive'](),
    exclusive
  );
  const actions = document.createElement('div');
  actions.className = 'spreadsheet-chart-toolbar';
  const status = document.createElement('p');
  status.className = 'spreadsheet-chart-status';
  status.setAttribute('role', 'status');
  const save = sheetButton(I18n.Save());
  save.type = 'submit';
  const close = sheetButton(I18n.Cancel(), () => dialog.close());
  actions.append(save, close);
  form.append(label, exclusiveLabel, actions, status);
  dialog.append(heading, form);

  let busy = false;
  // Access can be revoked while a dialog is open. Remove the source value
  // from the DOM immediately rather than leaving an outdated editable copy.
  function sync() {
    if (!canOpen()) {
      input.value = '';
      if (dialog.open) dialog.close();
      return;
    }
    const value = readValue();
    if (value === undefined) {
      input.value = '';
      if (dialog.open) dialog.close();
      return;
    }
    if (input.disabled || input.value === expected) {
      expected = value;
      input.value = value;
    }
    const writable = canEdit();
    exclusive.checked = authority().selected;
    exclusive.disabled = busy;
    input.disabled = busy || !writable;
    save.disabled = busy || !writable;
    if (!writable)
      status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
  }
  const off = onProjection(map, sync);
  map.observe(sync);
  dialog.addEventListener(
    'close',
    () => {
      off();
      map.unobserve(sync);
      input.value = '';
      dialog.remove();
    },
    { once: true }
  );

  exclusive.onchange = async () => {
    if (busy || !canOpen()) return;
    busy = true;
    save.disabled = true;
    exclusive.disabled = true;
    try {
      if (
        !(await toggleLiveCellAuthority(
          map,
          cell,
          view,
          sourceDocId,
          stillCurrent
        ))
      ) {
        status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
      } else {
        status.textContent = '';
      }
    } catch {
      status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
    } finally {
      busy = false;
      if (dialog.open) sync();
    }
  };

  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !canEdit() || expected === undefined) return;
    if (!validate(input.value)) {
      status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
      return;
    }
    busy = true;
    save.disabled = true;
    exclusive.disabled = true;
    try {
      if (
        await writeLiveCell(
          map,
          cell,
          input.value,
          expected,
          sourceDocId,
          stillCurrent,
          view
        )
      ) {
        if (dialog.open) dialog.close();
      } else if (dialog.open) {
        status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
      }
    } catch {
      if (dialog.open) {
        status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
      }
    } finally {
      busy = false;
      if (dialog.open) sync();
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  sync();
  if (!input.disabled) {
    input.focus();
    input.select();
  } else exclusive.focus();
  return true;
}

// The native diagram callback uses the same editor as other references.
export const openLiveShapeLabelEditor = openLiveCellEditor;
