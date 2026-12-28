import { I18n } from '@affine/i18n';
import {
  assignDatabaseAuthority,
  databaseAuthorityRecords,
  type DatabaseBlockModel,
  databaseCellAuthority,
  databaseDetailWriter,
  nativeDatabaseViewWriter,
  supportsDatabaseAuthority,
} from '@blocksuite/affine/model';

import { sheetButton } from '../../components/spreadsheet/controls';
import {
  authorityDialogSelection,
  type AuthorityDraft,
} from './database-authority-selection';
import { authorizeSourceEdit, type SourceServices } from './source';

/** Source-side recovery, including when a destination representation was
 * removed or is inaccessible. Never reveal its document/view identity. */
export async function openDatabaseAuthorityDialog(
  model: DatabaseBlockModel,
  services: SourceServices
) {
  const { store } = model;
  const current = () =>
    !store.readonly && store.getModelById(model.id) === model;
  const authorize = () => authorizeSourceEdit(services, [store.id], current);
  if (!services.docs.localDatabaseAuthorityEnabled || !(await authorize()))
    return false;

  const dialog = document.createElement('dialog');
  dialog.className = 'spreadsheet-chart-dialog';
  const title = I18n['com.affine.spreadsheet.source-exclusive']();
  dialog.setAttribute('aria-label', title);
  const heading = document.createElement('h2');
  heading.textContent = title;
  const form = document.createElement('form');
  form.className = 'spreadsheet-chart-form';
  const row = document.createElement('select');
  const column = document.createElement('select');
  const view = document.createElement('select');
  function field(name: string, select: HTMLSelectElement) {
    const label = document.createElement('label');
    label.append(name, select);
    return label;
  }
  function addOption(select: HTMLSelectElement, value: string, text: string) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const save = sheetButton(I18n.Save());
  save.type = 'submit';
  const close = sheetButton(I18n.Cancel(), () => dialog.close());
  form.append(
    field(I18n['com.affine.spreadsheet.database-row'](), row),
    field(I18n['com.affine.spreadsheet.database-property'](), column),
    field(title, view),
    status,
    save,
    close
  );
  dialog.append(heading, form);
  let expected: string | undefined;
  let draft: AuthorityDraft | undefined;
  let conflicted = false;
  let busy = false;
  let disposed = false;
  function render() {
    if (!current() || disposed) {
      if (dialog.open) dialog.close();
      return;
    }
    const previousRow = row.value;
    const previousColumn = column.value;
    row.replaceChildren();
    column.replaceChildren();
    view.replaceChildren();
    const locks = databaseAuthorityRecords(store.spaceDoc).filter(
      lock => lock.databaseId === model.id
    );
    for (const item of model.children)
      addOption(row, item.id, item.text?.toString() || item.id);
    for (const id of new Set(locks.map(lock => lock.rowId))) {
      if (!model.children.some(item => item.id === id))
        addOption(row, id, I18n['com.affine.spreadsheet.linked-cell']());
    }
    if ([...row.options].some(o => o.value === previousRow))
      row.value = previousRow;
    for (const item of model.props.columns) {
      if (supportsDatabaseAuthority(model, row.value, item.id))
        addOption(column, item.id, item.name);
    }
    for (const lock of locks.filter(lock => lock.rowId === row.value)) {
      if (![...column.options].some(o => o.value === lock.columnId))
        addOption(
          column,
          lock.columnId,
          I18n['com.affine.spreadsheet.linked-cell']()
        );
    }
    if ([...column.options].some(o => o.value === previousColumn))
      column.value = previousColumn;
    addOption(view, '', I18n['com.affine.spreadsheet.database-shared']());
    if (supportsDatabaseAuthority(model, row.value, column.value)) {
      for (const item of model.props.views) {
        addOption(
          view,
          nativeDatabaseViewWriter(store.id, model.id, item.id),
          item.name
        );
      }
      addOption(
        view,
        databaseDetailWriter(store.id, model.id),
        I18n['com.affine.spreadsheet.database-detail']()
      );
    }
    const owner = databaseCellAuthority(model, row.value, column.value);
    const selection = authorityDialogSelection(
      row.value,
      column.value,
      owner,
      [...view.options].map(o => o.value),
      draft
    );
    view.value = selection.writer;
    conflicted = selection.conflicted;
    expected = selection.expected;
    const ownerVisible = selection.ownerVisible;
    status.textContent = conflicted
      ? I18n['com.affine.linked-data.ganttConflict']()
      : owner && !ownerVisible
        ? I18n['com.affine.spreadsheet.linked-cell']()
        : '';
    save.disabled = busy || conflicted || !row.value || !column.value;
  }
  row.onchange = column.onchange = () => {
    draft = undefined;
    render();
  };
  view.onchange = () => {
    draft = {
      rowId: row.value,
      columnId: column.value,
      writer: view.value,
      before: databaseCellAuthority(model, row.value, column.value),
    };
    render();
  };
  const permission = services.guard.can$('Doc_Read', store.id);
  const writePermission = services.guard.can$('Doc_Update', store.id);
  const closeIfRevoked = () => {
    if (
      dialog.open &&
      (permission.value !== true ||
        writePermission.value !== true ||
        !services.docs.list.nonTrashDocsIds$.value.includes(store.id))
    )
      dialog.close();
  };
  const reads = permission.subscribe(closeIfRevoked);
  const writes = writePermission.subscribe(closeIfRevoked);
  const pages = services.docs.list.nonTrashDocsIds$.subscribe(closeIfRevoked);
  store.spaceDoc.on('afterTransaction', render);
  dialog.addEventListener(
    'close',
    () => {
      disposed = true;
      store.spaceDoc.off('afterTransaction', render);
      reads.unsubscribe();
      writes.unsubscribe();
      pages.unsubscribe();
      dialog.remove();
    },
    { once: true }
  );
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || disposed || conflicted) return;
    const rowId = row.value;
    const columnId = column.value;
    const writer = view.value || null;
    const before = expected;
    busy = true;
    row.disabled = column.disabled = view.disabled = save.disabled = true;
    try {
      if (
        !(await authorize()) ||
        disposed ||
        databaseCellAuthority(model, rowId, columnId) !== before
      )
        return;
      if (
        writer &&
        ![
          ...model.props.views.map(item =>
            nativeDatabaseViewWriter(store.id, model.id, item.id)
          ),
          databaseDetailWriter(store.id, model.id),
        ].includes(writer)
      )
        return;
      if (assignDatabaseAuthority(model, rowId, columnId, writer))
        dialog.close();
    } finally {
      busy = false;
      if (!disposed) {
        row.disabled = column.disabled = view.disabled = false;
        render();
      }
    }
  };
  document.body.append(dialog);
  render();
  dialog.showModal();
  closeIfRevoked();
  return true;
}
