import type { DocsService } from '@affine/core/modules/doc';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import { I18n } from '@affine/i18n';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import type { ShapeElementModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { sheetButton } from './controls';
import { liveCellAuthority, shapeLabelBindings } from './live-values';
import { coordinates } from './model';
import { editSheet } from './sheet-history';

export function openShapeBindingDialog(
  store: Store,
  shape: ShapeElementModel,
  docs: DocsService,
  guard: GuardService
) {
  const currentShape = () =>
    !store.readonly &&
    !shape.isLocked() &&
    getSurfaceBlock(store)?.getElementById(shape.id) === shape;
  if (!currentShape()) return;
  const existingMap = () =>
    store.spaceDoc.share.has(spreadsheetKey)
      ? spreadsheetMap(store.spaceDoc)
      : undefined;
  const key = 'shape-label:' + shape.id;
  const initialMap = existingMap();
  const before = initialMap?.get(key);
  const binding = initialMap
    ? shapeLabelBindings(initialMap).get(shape.id)
    : undefined;
  const dialog = document.createElement('dialog');
  dialog.className = 'spreadsheet-chart-dialog';
  const title = I18n['com.affine.spreadsheet.link.edit']();
  dialog.setAttribute('aria-label', title);
  const heading = document.createElement('h2');
  heading.textContent = title;
  const form = document.createElement('form');
  form.className = 'spreadsheet-chart-form';
  function field<T extends HTMLInputElement | HTMLSelectElement>(
    title: string,
    input: T
  ): T {
    const label = document.createElement('label');
    label.append(title, input);
    form.append(label);
    return input;
  }
  const search = field(
    I18n['com.affine.linked-data.find'](),
    document.createElement('input')
  );
  const source = field(
    I18n['com.affine.spreadsheet.source'](),
    document.createElement('select')
  );
  const cell = field(
    I18n['com.affine.spreadsheet.link.cell'](),
    document.createElement('input')
  );
  cell.value = binding?.cell ?? 'A1';
  cell.required = true;
  cell.autocomplete = 'off';
  cell.spellcheck = false;
  const prefix = field(
    I18n['com.affine.spreadsheet.link.prefix'](),
    document.createElement('input')
  );
  prefix.value = binding?.prefix ?? '';
  prefix.maxLength = 200;
  const suffix = field(
    I18n['com.affine.spreadsheet.link.suffix'](),
    document.createElement('input')
  );
  suffix.value = binding?.suffix ?? '';
  suffix.maxLength = 200;
  const status = document.createElement('p');
  status.className = 'spreadsheet-chart-status';
  status.setAttribute('role', 'status');
  const controls = document.createElement('div');
  controls.className = 'spreadsheet-chart-toolbar';
  const cancel = sheetButton(I18n.Cancel(), () => dialog.close());
  const unlink = sheetButton(I18n['com.affine.spreadsheet.link.remove']());
  unlink.hidden = before === undefined;
  const apply = sheetButton(I18n['com.affine.spreadsheet.link.confirm']());
  apply.type = 'submit';
  apply.disabled = true;
  controls.append(cancel, unlink, apply);
  form.append(controls, status);
  dialog.append(heading, form);
  document.body.append(dialog);
  let sequence = 0;
  let selected = binding?.sourceDocId ?? store.id;
  let busy = false;
  dialog.addEventListener(
    'close',
    () => {
      sequence++;
      dialog.remove();
    },
    { once: true }
  );

  async function refreshPages() {
    const current = ++sequence;
    const query = search.value.trim().toLocaleLowerCase();
    const list = docs.list;
    const ids = [
      store.id,
      selected,
      ...list.nonTrashDocsIds$.value.filter(
        id => id !== store.id && id !== selected
      ),
    ];
    const candidates = [...new Set(ids)]
      .filter(id => list.nonTrashDocsIds$.value.includes(id))
      .filter(
        id =>
          id === selected ||
          id === store.id ||
          (list.doc$(id).value?.title$.value ?? '')
            .toLocaleLowerCase()
            .includes(query)
      )
      .slice(0, 40);
    const pages = await Promise.all(
      candidates.map(async id => {
        try {
          if (!(await guard.can('Doc_Read', id))) return;
          if (
            !list.nonTrashDocsIds$.value.includes(id) ||
            !guard.can$('Doc_Read', id).value
          )
            return;
          const name =
            list.doc$(id).value?.title$.value ||
            I18n['com.affine.linked-data.empty']();
          return {
            id,
            name:
              id === store.id
                ? I18n['com.affine.linked-data.thisPage']() + ' · ' + name
                : name,
          };
        } catch {
          return;
        }
      })
    );
    if (!dialog.open || current !== sequence) return;
    source.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = I18n['com.affine.linked-data.choosePage']();
    source.append(placeholder);
    for (const page of pages) {
      if (
        !page ||
        !list.nonTrashDocsIds$.value.includes(page.id) ||
        !guard.can$('Doc_Read', page.id).value
      )
        continue;
      const option = document.createElement('option');
      option.value = page.id;
      option.textContent = page.name;
      source.append(option);
    }
    if (Array.from(source.options).some(option => option.value === selected))
      source.value = selected;
    else {
      // A revoked or missing selection is not silently replaced by another source.
      source.value = '';
      selected = '';
    }
    apply.disabled = busy || !selected;
  }
  const fail = () => {
    if (dialog.open)
      status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
  };
  search.oninput = () => {
    refreshPages().catch(fail);
  };
  source.onchange = () => {
    selected = source.value;
    apply.disabled = busy || !selected;
  };
  cell.oninput = () => cell.setCustomValidity('');
  async function change(remove: boolean) {
    if (busy || !currentShape()) return;
    const cellId = cell.value.trim().toUpperCase();
    if (!remove && (!coordinates(cellId) || !selected)) {
      cell.setCustomValidity(I18n['com.affine.spreadsheet.link.address']());
      cell.reportValidity();
      return;
    }
    const sourceId = selected;
    const next = {
      sourceDocId: sourceId,
      cell: cellId,
      prefix: prefix.value,
      suffix: suffix.value,
    };
    busy = true;
    apply.disabled = true;
    unlink.disabled = true;
    try {
      const visible = () => docs.list.nonTrashDocsIds$.value;
      if (
        !(await guard.can('Doc_Read', store.id)) ||
        !(await guard.can('Doc_Update', store.id)) ||
        (!remove && !(await guard.can('Doc_Read', sourceId))) ||
        !dialog.open ||
        !visible().includes(store.id) ||
        (!remove && !visible().includes(sourceId)) ||
        !guard.can$('Doc_Read', store.id).value ||
        !guard.can$('Doc_Update', store.id).value ||
        (!remove && !guard.can$('Doc_Read', sourceId).value) ||
        !currentShape() ||
        existingMap()?.get(key) !== before
      )
        throw new Error('Source changed or unavailable');
      if (
        initialMap &&
        binding &&
        (remove ||
          sourceId !== binding.sourceDocId ||
          cellId !== binding.cell) &&
        liveCellAuthority(
          initialMap,
          binding.cell,
          'shape:' + shape.id,
          binding.sourceDocId
        ).selected
      ) {
        status.textContent =
          I18n['com.affine.spreadsheet.link.release-authority']();
        return;
      }
      const map = spreadsheetMap(store.spaceDoc);
      if (!remove && !before && shapeLabelBindings(map).size >= 100)
        throw new Error('Too many linked labels');
      editSheet(map, () => {
        if (remove) map.delete(key);
        else map.set(key, JSON.stringify(next));
      });
      dialog.close();
    } catch {
      if (dialog.open)
        status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
    } finally {
      busy = false;
      apply.disabled = !selected;
      unlink.disabled = false;
    }
  }
  unlink.onclick = () => {
    change(true).catch(fail);
  };
  form.onsubmit = event => {
    event.preventDefault();
    change(false).catch(fail);
  };
  dialog.showModal();
  refreshPages().catch(fail);
}
