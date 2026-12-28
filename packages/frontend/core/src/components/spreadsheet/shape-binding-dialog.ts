import type { DocsService } from '@affine/core/modules/doc';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { GuardService } from '@affine/core/modules/permissions';
import { I18n } from '@affine/i18n';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  canvasStyleBindingKey,
  type CanvasStyleField,
  ConnectorElementModel,
  FrameBlockModel,
  GroupElementModel,
  type ShapeElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { sheetButton } from './controls';
import {
  canvasLabelBindingKey,
  canvasLabelBindings,
  cellAuthority,
  connectorStyleBindings,
  frameLabelBindings,
  groupLabelBindings,
  shapeStyleBindings,
} from './live-values';
import { coordinates } from './model';
import { editSheet } from './sheet-history';

export function openShapeBindingDialog(
  store: Store,
  shape:
    | ShapeElementModel
    | ConnectorElementModel
    | GroupElementModel
    | FrameBlockModel,
  docs: DocsService,
  guard: GuardService,
  fieldKind?: CanvasStyleField
) {
  const currentShape = () =>
    !store.readonly &&
    !shape.isLocked() &&
    (shape instanceof FrameBlockModel
      ? store.getModelById(shape.id)
      : getSurfaceBlock(store)?.getElementById(shape.id)) === shape;
  if (!currentShape()) return;
  const existingMap = () =>
    store.spaceDoc.share.has(spreadsheetKey)
      ? spreadsheetMap(store.spaceDoc)
      : undefined;
  const kind =
    shape instanceof ConnectorElementModel
      ? 'connector'
      : shape instanceof GroupElementModel
        ? 'group'
        : shape instanceof FrameBlockModel
          ? 'frame'
          : 'shape';
  if ((kind === 'group' || kind === 'frame') && fieldKind) return;
  if (
    fieldKind &&
    !(
      kind === 'shape'
        ? ['fillColor', 'strokeColor', 'strokeWidth']
        : ['stroke', 'strokeWidth']
    ).includes(fieldKind)
  )
    return;
  const styleBindings =
    kind === 'shape' ? shapeStyleBindings : connectorStyleBindings;
  const key = fieldKind
    ? canvasStyleBindingKey(
        kind === 'shape' ? 'shape' : 'connector',
        shape.id,
        fieldKind
      )
    : canvasLabelBindingKey(kind, shape.id);
  const view = kind + ':' + shape.id + (fieldKind ? ':' + fieldKind : '');
  const initialMap = existingMap();
  const before = initialMap?.get(key);
  const labelBinding =
    !fieldKind && initialMap
      ? canvasLabelBindings(initialMap).get(shape.id)
      : undefined;
  const binding =
    fieldKind && initialMap
      ? styleBindings(initialMap).get(key)
      : labelBinding || undefined;
  // Ambiguous or malformed imported metadata should be reported by audit,
  // never silently rebound over another representation's identity.
  if (
    (labelBinding && labelBinding.kind !== kind) ||
    (before !== undefined && !binding)
  )
    return;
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
  prefix.value = labelBinding ? (labelBinding.prefix ?? '') : '';
  if (fieldKind) prefix.closest('label')?.setAttribute('hidden', '');
  prefix.maxLength = 200;
  const suffix = field(
    I18n['com.affine.spreadsheet.link.suffix'](),
    document.createElement('input')
  );
  suffix.value = labelBinding ? (labelBinding.suffix ?? '') : '';
  if (fieldKind) suffix.closest('label')?.setAttribute('hidden', '');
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
      ...(!fieldKind ? { prefix: prefix.value, suffix: suffix.value } : {}),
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
        binding &&
        (remove || sourceId !== binding.sourceDocId || cellId !== binding.cell)
      ) {
        // Read the actual old canonical authority even if its value is
        // locked, formula-driven, no longer editable, or not yet projected.
        // Unreadable old sources cannot prove safe removal of their owner.
        const oldId = binding.sourceDocId;
        if (
          !(await guard.can('Doc_Read', oldId)) ||
          !visible().includes(oldId) ||
          !guard.can$('Doc_Read', oldId).value
        ) {
          throw new Error('Original source unavailable');
        }
        const old = oldId === store.id ? undefined : docs.open(oldId);
        try {
          await old?.doc.waitForSyncReady();
          const canonical = old?.doc.blockSuiteDoc ?? store;
          if (
            !dialog.open ||
            !currentShape() ||
            existingMap()?.get(key) !== before ||
            !visible().includes(store.id) ||
            !visible().includes(oldId) ||
            !guard.can$('Doc_Read', oldId).value ||
            !guard.can$('Doc_Read', store.id).value ||
            !guard.can$('Doc_Update', store.id).value ||
            (!remove &&
              (!visible().includes(sourceId) ||
                !guard.can$('Doc_Read', sourceId).value))
          )
            throw new Error('Source changed or unavailable');
          if (
            canonical.spaceDoc.share.has(spreadsheetKey) &&
            cellAuthority(spreadsheetMap(canonical.spaceDoc), binding.cell) ===
              JSON.stringify([store.id, view, binding.cell])
          ) {
            status.textContent =
              I18n['com.affine.spreadsheet.link.release-authority']();
            return;
          }
        } finally {
          old?.release();
        }
      }
      const map = spreadsheetMap(store.spaceDoc);
      if (
        !remove &&
        !before &&
        (fieldKind
          ? styleBindings(map).size
          : kind === 'group'
            ? groupLabelBindings(map).size
            : kind === 'frame'
              ? frameLabelBindings(map).size
              : [...canvasLabelBindings(map).values()].filter(
                  ref => ref.kind === 'shape' || ref.kind === 'connector'
                ).length) >= 100
      )
        throw new Error('Too many linked labels');
      const change = () => {
        if (remove) map.delete(key);
        else map.set(key, JSON.stringify(next));
      };
      // An arbitrary destination-only undo must not later remove an
      // authoritative cross-page representation. Only metadata edits that
      // keep the identical canonical source are in the sheet undo history.
      if (
        binding &&
        !remove &&
        sourceId === binding.sourceDocId &&
        cellId === binding.cell
      )
        editSheet(map, change);
      else store.spaceDoc.transact(change);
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
