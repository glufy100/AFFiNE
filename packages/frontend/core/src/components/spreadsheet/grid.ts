import { I18n } from '@affine/i18n';

import { mountCanvasCharts, placeSheetChart } from './canvas-charts';
import {
  asCheckboxState,
  beforeCheckbox,
  clearSheetCell,
  isSheetCheckboxKey,
  setSheetCell,
  sheetCheckboxState,
  toggleSheetCheckbox,
} from './cell-checkbox';
import { chartPng, renderChart } from './chart-image';
import { chartsIn, chartSnapshot, createSheetChart } from './chart-model';
import { type ChartPlacementActions, mountChartDialog } from './chart-panel';
import { openCsvPaste } from './csv-paste';
import { applyCellStyle, isCellStyleKey } from './format';
import { mountFormatToolbar } from './format-toolbar';
import { mountFormulaCompletion } from './formula-completion';
import { createGridWindow } from './grid-window';
import {
  canonicalCellWritable,
  canWriteLiveCell,
  captureLiveCell,
  cellAuthority,
  linkedCell,
  links,
  liveCellAuthority,
  onProjection,
  setSourceExclusive,
  toggleLiveCellAuthority,
  writeLiveCell,
} from './live-values';
import {
  address,
  calculateSheet,
  coordinates,
  sheetColumns,
  type SheetMap,
  sheetRows,
} from './model';
import {
  mountPinnedDatabasePicker,
  type PinnedRelationContext,
} from './pinned-database-picker';
import { bindSheetHistory, editSheet } from './sheet-history';
import {
  canWrite,
  cellAt,
  contains,
  hiddenRows,
  matches,
  merges,
  normalized,
  type Position,
  rangeOf,
  region,
  sheetRules,
  toggleMerge,
} from './sheet-layout';

type GridTag =
  | 'section'
  | 'header'
  | 'h2'
  | 'button'
  | 'form'
  | 'span'
  | 'input'
  | 'div'
  | 'footer';

function element<K extends GridTag>(tag: K, className?: string, text?: string) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export type SpreadsheetViewport = {
  cell: string;
  top: number;
  left: number;
};

// Keep the full label available to assistive technology even when the
// document header only has room for icons.
function actionIcon(button: HTMLButtonElement, path: string) {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const line = document.createElementNS(ns, 'path');
  line.setAttribute('d', path);
  icon.append(line);
  button.prepend(icon);
  button.title = button.textContent ?? '';
}

export function mountSpreadsheet(
  host: HTMLElement,
  map: SheetMap,
  readonly: boolean,
  options: ChartPlacementActions & {
    compact?: { grip: HTMLElement; actions: HTMLElement[] };
    initialCell?: string;
    pinnedRelation?: PinnedRelationContext;
    savedViewport?: SpreadsheetViewport;
    registerLibrary?: (show: () => void) => () => void;
    onViewportChange?: (state: SpreadsheetViewport) => void;
  } = {}
) {
  const surface = element('section', 'affine-prototype-spreadsheet');
  surface.setAttribute('aria-label', I18n['com.affine.spreadsheet.document']());
  const gridWindow = createGridWindow(renderWindow, map, readonly);
  const { viewport, grid, cells, chartViewport } = gridWindow;

  const controls = element('header', 'spreadsheet-controls');
  const actions = element('div', 'spreadsheet-actions');
  controls.append(actions);
  const destinations: Parameters<typeof mountChartDialog>[1] = [
    {
      label: I18n['com.affine.spreadsheet.name'](),
      place: key => placeSheetChart(map, key, chartViewport, viewport),
    },
  ];
  if (options.placeInNote) {
    destinations.push({
      label: I18n['com.affine.spreadsheet.page'](),
      place: options.placeInNote,
    });
  }
  if (options.placeChart) {
    destinations.push({
      label: I18n['com.affine.spreadsheet.canvas.name'](),
      place: options.placeChart,
    });
  }
  const insertChartImage = options.insertChartImage;
  if (insertChartImage) {
    destinations.push({
      label: I18n['com.affine.spreadsheet.image-on-page'](),
      async place(key) {
        const found = chartsIn(map).find(chart => chart.key === key);
        if (!found)
          throw new Error(I18n['com.affine.spreadsheet.chart.unavailable']());
        const snapshot = chartSnapshot(found.chart, calculateSheet(map));
        const image = await chartPng(renderChart(snapshot));
        await insertChartImage(
          image,
          snapshot.title || I18n['com.affine.spreadsheet.chart.name']()
        );
      },
    });
  }
  const chartDialog =
    !options.compact && !readonly ? mountChartDialog(map, destinations) : null;
  const unregisterLibrary = chartDialog
    ? options.registerLibrary?.(() =>
        chartDialog.show(undefined, undefined, undefined, 'library')
      )
    : undefined;
  if (chartDialog) {
    const insert = element(
      'button',
      'spreadsheet-action',
      I18n['com.affine.spreadsheet.chart.insert']()
    );
    insert.type = 'button';
    insert.classList.add('spreadsheet-primary-action');
    insert.onclick = () => {
      const create = () =>
        placeSheetChart(map, createSheetChart(map), chartViewport, viewport);
      editSheet(map, create);
      currentCell()?.focus({ preventScroll: true });
    };
    actionIcon(insert, 'M4 20V4M4 20h16M8 16v-5m5 5V5m5 11V8');
    actions.append(insert);
  }

  const relationPicker =
    !options.compact && !readonly && options.pinnedRelation
      ? mountPinnedDatabasePicker(map, options.pinnedRelation)
      : undefined;
  if (relationPicker) {
    const relation = element(
      'button',
      'spreadsheet-action',
      I18n['com.affine.spreadsheet.pinnedRelation']()
    );
    relation.type = 'button';
    relation.onclick = () => {
      if (finish(true) === false) return;
      relationPicker.open(
        extent ? rangeOf(normalized(selection, extent)) : currentAddress()
      );
    };
    actionIcon(
      relation,
      'M10 7H7a5 5 0 0 0 0 10h3m4-10h3a5 5 0 0 1 0 10h-3m-6-5h8'
    );
    actions.append(relation);
  }

  const formula = element('form', 'spreadsheet-formula');
  const selectedAddress = element('input', 'spreadsheet-address');
  selectedAddress.value = 'A1';
  selectedAddress.title = I18n['com.affine.spreadsheet.go-to']();
  selectedAddress.setAttribute(
    'aria-label',
    I18n['com.affine.spreadsheet.go-to']()
  );
  selectedAddress.maxLength = 24;
  selectedAddress.autocomplete = 'off';
  selectedAddress.spellcheck = false;
  selectedAddress.enterKeyHint = 'go';
  const formulaLabel = element('span', 'spreadsheet-fx', 'ƒx');
  const formulaInput = element('input');
  formulaInput.placeholder = I18n['com.affine.spreadsheet.formula.input']();
  formulaInput.setAttribute(
    'aria-label',
    I18n['com.affine.spreadsheet.formula.input']()
  );
  formulaInput.autocomplete = 'off';
  formulaInput.enterKeyHint = 'done';
  formulaInput.spellcheck = false;
  formulaInput.readOnly = readonly;
  formula.append(selectedAddress, formulaLabel, formulaInput);

  const status = element('span', 'spreadsheet-cell-status');
  status.setAttribute('role', 'status');
  const checkboxAction = element(
    'button',
    'spreadsheet-action',
    I18n['com.affine.spreadsheet.checkbox.name']()
  );
  checkboxAction.type = 'button';
  checkboxAction.setAttribute('aria-pressed', 'false');
  const authorityAction = element(
    'button',
    'spreadsheet-action',
    I18n['com.affine.spreadsheet.source-exclusive']()
  );
  authorityAction.type = 'button';
  authorityAction.setAttribute('aria-pressed', 'false');

  const mergeAction = element('button', 'spreadsheet-action');
  mergeAction.type = 'button';
  mergeAction.hidden = true;
  const clearFilters = element(
    'button',
    'spreadsheet-action',
    I18n['com.affine.spreadsheet.clear-filters']()
  );
  clearFilters.type = 'button';
  let rules = sheetRules(map),
    merged = merges(map);
  clearFilters.onclick = () => {
    editSheet(map, () => {
      for (const r of rules) if (r.kind === 'filter') map.delete(r.id);
    });
    currentCell()?.focus({ preventScroll: true });
  };
  const footer = element(
    'footer',
    'spreadsheet-footer',
    I18n['com.affine.spreadsheet.dimensions']()
  );
  let selection = { row: 0, column: 0 };
  let extent: Position | undefined;
  let filtered = new Set<number>();
  let formulaEdited = false;
  let formulaOriginal = '',
    cellOriginal = '';
  let formulaDraft: (() => boolean) | undefined;
  let cellDraft: (() => boolean) | undefined;
  let editing: HTMLInputElement | null = null;
  let editingAddress: string | null = null;
  let disposeCompletion: (() => void) | undefined;
  let calculate = calculateSheet(map, 'display');
  const currentAddress = () => address(selection.row, selection.column);
  const currentCell = () => cells.get(currentAddress());
  const raw = (key: string) => linkedCell(map, key) ?? map.get(key) ?? '';
  const isLinked = (key: string) => {
    const p = coordinates(key);
    return (
      linkedCell(map, key) !== undefined ||
      (!!p &&
        links(map).some(link => {
          const area = region(link.range);
          return area && contains(area, p);
        }))
    );
  };
  const view = options.compact ? 'canvas-grid' : 'sheet';
  function captureDraft(key: string) {
    const linked = isLinked(key);
    const source = linked && captureLiveCell(map, key, view);
    return () => isLinked(key) === linked && (!source || source());
  }
  function canEdit(key: string) {
    return (
      !readonly &&
      (isLinked(key)
        ? canWriteLiveCell(map, key, undefined, view)
        : canonicalCellWritable(map, key, view))
    );
  }
  authorityAction.onclick = () => {
    const cell = currentAddress();
    if (readonly) return;
    if (isLinked(cell)) {
      void toggleLiveCellAuthority(map, cell, view)
        .then(saved => {
          if (!saved)
            status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
          refreshCheckboxAction();
        })
        .catch(() => {
          status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
        });
    } else {
      editSheet(map, () =>
        setSourceExclusive(map, cell, cellAuthority(map, cell) !== view, view)
      );
      refreshCheckboxAction();
    }
    currentCell()?.focus({ preventScroll: true });
  };

  const formatting = readonly
    ? null
    : mountFormatToolbar(map, currentAddress, currentCell, viewport);
  const stopHistory = formatting
    ? bindSheetHistory(
        map,
        [surface, controls, formatting.toolbar],
        () =>
          ![...map].some(([k, v]) => k.startsWith('authority:') && v !== view)
      )
    : undefined;
  function selectedCells() {
    if (!extent) return filtered.has(selection.row) ? [] : [currentAddress()];
    const { a, b } = normalized(selection, extent);
    const limit = 50_000;
    if ((b.row - a.row + 1) * (b.column - a.column + 1) > limit) {
      status.textContent = I18n['com.affine.spreadsheet.csv.cell-limit']({
        limit: String(limit),
      });
      return [];
    }
    const result: string[] = [];
    for (let row = a.row; row <= b.row; row++) {
      if (filtered.has(row)) continue;
      for (let column = a.column; column <= b.column; column++) {
        const merge = merged.find(m => contains(m, { row, column }));
        const id = address(row, column);
        if (!merge || cellAt(merge.a) === id) result.push(id);
      }
    }
    return result;
  }
  // Check the whole selection before writing. A linked or invalid cell must
  // never leave half a range cleared or converted to checkboxes.
  function changeSelection(action: 'checkbox' | 'clear') {
    const clear = action === 'clear';
    if (readonly || finish(true) === false) return;
    const ids = selectedCells();
    if (!ids.length) return;
    const remove = sheetCheckboxState(map, currentAddress()) !== undefined;
    const changes: string[] = [];
    for (const id of ids) {
      if (isLinked(id) || !canEdit(id)) {
        status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
        return;
      }
      const active = sheetCheckboxState(map, id) !== undefined;
      if (!clear && active !== remove) continue;
      const state = asCheckboxState(raw(id));
      if (!clear && !remove && state === undefined) {
        status.textContent = I18n['com.affine.spreadsheet.checkbox.invalid']();
        return;
      }
      const next = clear
        ? ''
        : remove
          ? beforeCheckbox(map, id)
          : state
            ? 'VRAI'
            : 'FAUX';
      if (!canWrite(rules, id, next)) {
        status.textContent = I18n['com.affine.spreadsheet.invalid-value']();
        return;
      }
      changes.push(id);
    }
    editSheet(map, () => {
      for (const id of changes) {
        if (clear) clearSheetCell(map, id, view);
        else toggleSheetCheckbox(map, id, true, view);
      }
    });
    status.textContent = '';
    currentCell()?.focus({ preventScroll: true });
  }
  checkboxAction.onclick = () => changeSelection('checkbox');
  if (options.compact) {
    formula.prepend(options.compact.grip);
    if (!readonly) {
      checkboxAction.setAttribute(
        'aria-label',
        I18n['com.affine.spreadsheet.checkbox.name']()
      );
      checkboxAction.textContent = '☑';
      authorityAction.textContent = '◎';
      authorityAction.setAttribute(
        'aria-label',
        I18n['com.affine.spreadsheet.source-exclusive']()
      );
      authorityAction.title = I18n['com.affine.spreadsheet.source-exclusive']();
      formula.append(
        checkboxAction,
        mergeAction,
        clearFilters,
        authorityAction
      );
    }
    formula.append(...options.compact.actions);
  } else {
    if (!readonly) {
      actionIcon(
        checkboxAction,
        'M6 3.5h12a2.5 2.5 0 0 1 2.5 2.5v12a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V6A2.5 2.5 0 0 1 6 3.5ZM8 12l3 3 5-6'
      );
      actionIcon(clearFilters, 'M3 5h18l-7 8v6l-4 2v-8zM3 2l18 20');
      actionIcon(
        authorityAction,
        'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z'
      );
      actions.append(
        checkboxAction,
        mergeAction,
        clearFilters,
        authorityAction
      );
    }
    if (!readonly) surface.append(controls);
  }
  if (!readonly) surface.append(status);
  const stage = element('div', 'spreadsheet-sheet-stage');
  stage.append(viewport);
  surface.append(formula, stage);
  if (!options.compact) surface.append(footer);
  const disposeFormula = readonly
    ? undefined
    : mountFormulaCompletion(surface, formulaInput);
  host.replaceChildren(surface);
  const disposeCharts = options.compact
    ? undefined
    : mountCanvasCharts(stage, chartViewport, map, readonly, options, 'sheet');

  function refreshCheckboxAction() {
    const key = currentAddress();
    const linked = isLinked(key);
    const authority = linked
      ? liveCellAuthority(map, key, view)
      : { selected: cellAuthority(map, key) === view, editable: true };
    checkboxAction.disabled = readonly || linked || !canEdit(key);
    formulaInput.readOnly = !canEdit(key);
    authorityAction.disabled = readonly || !authority.editable;
    authorityAction.setAttribute('aria-pressed', String(authority.selected));
    const checkbox = sheetCheckboxState(map, currentAddress()) !== undefined;
    checkboxAction.setAttribute('aria-pressed', String(checkbox));
    const label = checkbox
      ? I18n['com.affine.spreadsheet.checkbox.remove']()
      : I18n['com.affine.spreadsheet.checkbox.name']();
    checkboxAction.setAttribute('aria-label', label);
    if (options.compact) checkboxAction.textContent = checkbox ? '☒' : '☑';
    else if (checkboxAction.textContent !== label) {
      checkboxAction.textContent = label;
      actionIcon(
        checkboxAction,
        checkbox
          ? 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 9l6 6m0-6-6 6'
          : 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM8 12l3 3 5-6'
      );
    }
    checkboxAction.title = checkbox
      ? I18n['com.affine.spreadsheet.checkbox.remove']()
      : I18n['com.affine.spreadsheet.checkbox.add']();
  }

  function renderCheckbox(
    cell: HTMLTableCellElement,
    id: string,
    checked: boolean
  ) {
    let input = cell.querySelector<HTMLInputElement>(
      '.spreadsheet-cell-checkbox'
    );
    if (!input) {
      input = element('input', 'spreadsheet-cell-checkbox');
      input.type = 'checkbox';
      input.tabIndex = -1;
      input.disabled = readonly;
      input.setAttribute(
        'aria-label',
        I18n['com.affine.spreadsheet.checkbox.address']({ address: id })
      );
      input.onclick = event => {
        // Selecting a grid cell refreshes its native checkbox. Let the input
        // finish its default click action before changing the grid selection.
        event.stopPropagation();
        if (event.shiftKey) {
          event.preventDefault();
          const position = coordinates(id);
          if (position) extend(position);
        }
      };
      input.onchange = event => {
        const checkbox = event.currentTarget as HTMLInputElement;
        const next = checkbox.checked;
        const position = coordinates(id);
        if (
          !position ||
          finish(true) === false ||
          sheetCheckboxState(map, id) === undefined
        ) {
          refresh();
          return;
        }
        // The native change has fired. Capture the value above, so refreshing
        // or remounting the input during selection cannot undo the intended edit.
        select(position, { focus: false, reveal: false });
        if (!write(id, next ? 'VRAI' : 'FAUX')) refresh();
      };
      cell.replaceChildren(input);
    }
    input.disabled = !canEdit(id);
    input.checked = checked;
    cell.title = checked
      ? I18n['com.affine.spreadsheet.checkbox.checked']()
      : I18n['com.affine.spreadsheet.checkbox.unchecked']();
    cell.setAttribute('aria-label', `${id}, ${cell.title}`);
  }

  function refresh() {
    for (const [id, cell] of cells) {
      // A remote change can refresh the grid while the user is still typing.
      // Keep the active editor mounted until it commits or cancels the draft.
      if (id === editingAddress) continue;
      const checked = sheetCheckboxState(map, id);
      if (checked !== undefined) {
        renderCheckbox(cell, id, checked);
        continue;
      }
      const value = calculate(id);
      if (
        !cell.firstElementChild &&
        cell.textContent === value &&
        cell.title === value
      )
        continue;
      cell.textContent = value;
      cell.title = value;
      cell.setAttribute('aria-label', value ? `${id}, ${value}` : id);
    }
    refreshCheckboxAction();
    if (!formulaEdited && formulaInput.value !== raw(currentAddress()))
      formulaInput.value = raw(currentAddress());
  }

  function refreshFormats() {
    for (const [id, cell] of cells) {
      applyCellStyle(cell, map, id);
      const pos = coordinates(id);
      if (!pos) continue;
      for (const rule of rules) {
        if (
          rule.kind !== 'format' ||
          !contains(rule, pos) ||
          !matches(rule, calculate(id))
        )
          continue;
        if (rule.color && /^#[a-f0-9]{6}$/i.test(rule.color))
          cell.style.color = rule.color;
        if (rule.background && /^#[a-f0-9]{6}$/i.test(rule.background))
          cell.style.backgroundColor = rule.background;
      }
    }
    formatting?.refresh();
  }

  function write(
    key: string,
    value: string,
    expected?: string,
    draft?: () => boolean
  ) {
    if (readonly) return false;
    const message = !canEdit(key)
      ? I18n['com.affine.spreadsheet.linked-cell']()
      : (draft && !draft()) || (expected !== undefined && expected !== raw(key))
        ? I18n['com.affine.spreadsheet.cell-changed']()
        : !canWrite(rules, key, value)
          ? I18n['com.affine.spreadsheet.invalid-value']()
          : '';
    status.textContent = message;
    if (message) {
      formulaInput.value = raw(key);
      return false;
    }
    if (isLinked(key)) {
      // Keep the destination untouched. A permission or source revision
      // change while the async write is pending rejects the edit.
      const original = expected ?? raw(key);
      void writeLiveCell(map, key, value, original, undefined, draft, view)
        .then(saved => {
          if (!saved) {
            status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
            refresh();
          }
        })
        .catch(() => {
          status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
          refresh();
        });
      return true;
    }
    editSheet(map, () => setSheetCell(map, key, value, view));
    return true;
  }

  const selectedMerge = () => merged.find(r => contains(r, selection));
  function paintRange() {
    const area = extent ? normalized(selection, extent) : undefined;
    for (const [id, cell] of cells) {
      const p = coordinates(id);
      cell.toggleAttribute('data-range', !!area && !!p && contains(area, p));
    }
    const active = selectedMerge();
    mergeAction.hidden =
      !active && (!area || cellAt(area.a) === cellAt(area.b));
    const mergeLabel = active
      ? I18n['com.affine.spreadsheet.unmerge']()
      : I18n['com.affine.spreadsheet.merge']();
    if (mergeAction.textContent !== mergeLabel) {
      mergeAction.textContent = mergeLabel;
      if (!options.compact)
        actionIcon(
          mergeAction,
          active
            ? 'M2 5h20v14H2zM12 5v14M9 12H5l2-2m-2 2 2 2m8-2h4l-2-2m2 2-2 2'
            : 'M2 5h20v14H2zM5 12h5l-2-2m2 2-2 2m11-2h-5l2-2m-2 2 2 2'
        );
    }
    clearFilters.hidden = !rules.some(r => r.kind === 'filter');
    if (document.activeElement !== selectedAddress)
      selectedAddress.value = area ? rangeOf(area) : currentAddress();
  }
  mergeAction.onclick = () => {
    const active = selectedMerge();
    const area = active ?? normalized(selection, extent ?? selection);
    if (editSheet(map, () => toggleMerge(map, area, !!active))) select(area.a);
    else status.textContent = I18n['com.affine.spreadsheet.merge-conflict']();
  };
  function extend(to: Position) {
    extent = to;
    formatting?.hide();
    paintRange();
    saveViewport();
  }
  function paintSelection() {
    paintRange();
    const cell = currentCell();
    viewport.tabIndex = cell ? -1 : 0;
    if (cell) {
      cell.tabIndex = 0;
      cell.setAttribute('aria-selected', 'true');
    }
  }

  function renderWindow() {
    const focused = grid.contains(document.activeElement);
    if (!gridWindow.render(() => finish(true))) return;
    refresh();
    refreshFormats();
    paintSelection();
    if (focused) (currentCell() ?? viewport).focus({ preventScroll: true });
  }

  function saveViewport() {
    options.onViewportChange?.({
      cell: currentAddress(),
      top: viewport.scrollTop,
      left: viewport.scrollLeft,
    });
  }

  function select(
    position: typeof selection,
    { focus = true, align = false, reveal = true } = {}
  ) {
    formatting?.hide();
    const previous = currentCell();
    if (previous) {
      previous.tabIndex = -1;
      previous.removeAttribute('aria-selected');
    }
    extent = undefined;
    position = merged.find(r => contains(r, position))?.a ?? position;
    selection = position;
    status.textContent = '';
    refreshCheckboxAction();
    selectedAddress.value = currentAddress();
    formulaInput.value = raw(currentAddress());
    if (reveal) gridWindow.reveal(position.row, position.column, align);
    saveViewport();
    renderWindow();
    paintSelection();
    formatting?.refresh();
    if (focus) (currentCell() ?? viewport).focus({ preventScroll: true });
  }

  function move(columns: number, rows: number, expand = false) {
    const mergedCell = selectedMerge();
    const from = expand
      ? (extent ?? selection)
      : mergedCell && (columns > 0 || rows > 0)
        ? mergedCell.b
        : selection;
    let row = Math.min(
      sheetRows - 1,
      Math.max(0, (rows ? from : expand ? from : selection).row + rows)
    );
    if (rows)
      while (filtered.has(row) && row + rows >= 0 && row + rows < sheetRows)
        row += rows;
    const column = Math.min(
      sheetColumns - 1,
      Math.max(0, (columns ? from : expand ? from : selection).column + columns)
    );
    if (expand) {
      gridWindow.reveal(row, column);
      renderWindow();
      extend({ row, column });
    } else select({ row, column });
  }

  function finish(save: boolean) {
    if (!editing || !editingAddress) return;
    const key = editingAddress;
    const value = editing.value;
    const input = editing;
    editing = null;
    editingAddress = null;
    disposeCompletion?.();
    disposeCompletion = undefined;
    input.remove();
    const saved = !save || write(key, value, cellOriginal, cellDraft);
    refresh();
    return saved;
  }

  function start(initial?: string) {
    if (readonly || editing) return;
    if (!canEdit(currentAddress())) {
      status.textContent = I18n['com.affine.spreadsheet.linked-cell']();
      return;
    }
    formatting?.hide();
    if (!currentCell()) select(selection, { focus: false });
    const cell = currentCell();
    if (!cell) return;
    editingAddress = currentAddress();
    const input = element('input', 'spreadsheet-cell-entry');
    cellOriginal = raw(editingAddress);
    cellDraft = captureDraft(editingAddress);
    input.value = initial ?? cellOriginal;
    input.setAttribute(
      'aria-label',
      I18n['com.affine.spreadsheet.edit-cell']({ address: editingAddress })
    );
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.spellcheck = false;
    editing = input;
    applyCellStyle(input, map, editingAddress);
    cell.replaceChildren(input);
    disposeCompletion = mountFormulaCompletion(surface, input);
    input.onblur = () => finish(true);
    input.onkeydown = event => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
        select(selection);
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const step = event.shiftKey ? -1 : 1;
        if (finish(true) === false) return;
        move(event.key === 'Tab' ? step : 0, event.key === 'Enter' ? step : 0);
      }
    };
    input.focus({ preventScroll: true });
    const end = input.value.length;
    input.setSelectionRange(end, end);
    if (initial?.startsWith('=')) input.dispatchEvent(new Event('input'));
  }

  formula.onsubmit = event => {
    event.preventDefault();
    if (document.activeElement === selectedAddress) {
      const area = region(selectedAddress.value.trim());
      if (area && cellAt(area.a) !== cellAt(area.b)) {
        select(area.a, { align: true });
        extend(area.b);
        return;
      }
      const position = area?.a;
      if (!position) {
        selectedAddress.setCustomValidity(
          I18n['com.affine.spreadsheet.invalid-address']()
        );
        selectedAddress.reportValidity();
        return;
      }
      select(position, { align: true });
      return;
    }
    const saved =
      !formulaEdited ||
      write(
        currentAddress(),
        formulaInput.value,
        formulaOriginal,
        formulaDraft
      );
    formulaEdited = false;
    if (saved) move(0, 1);
  };
  selectedAddress.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      formula.requestSubmit();
    }
  };
  selectedAddress.oninput = () => selectedAddress.setCustomValidity('');
  selectedAddress.onfocus = () => {
    formatting?.hide();
    selectedAddress.select();
  };
  selectedAddress.onblur = () => {
    selectedAddress.setCustomValidity('');
    selectedAddress.value = currentAddress();
  };

  formulaInput.onkeydown = event => {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      formula.requestSubmit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      formulaEdited = false;
      formulaInput.value = raw(currentAddress());
      select(selection);
    }
  };
  formulaInput.oninput = () => {
    if (!formulaEdited) {
      formulaOriginal = raw(currentAddress());
      formulaDraft = captureDraft(currentAddress());
    }
    formulaEdited = true;
  };
  formulaInput.onblur = () => {
    if (formulaEdited)
      write(
        currentAddress(),
        formulaInput.value,
        formulaOriginal,
        formulaDraft
      );
    formulaEdited = false;
  };
  formulaInput.onfocus = () => {
    formulaOriginal = raw(currentAddress());
    formatting?.hide();
    formulaInput.value = raw(currentAddress());
  };

  function cellFrom(target: EventTarget | null) {
    const node =
      target instanceof Element ? target.closest('td[data-address]') : null;
    return coordinates((node as HTMLElement | null)?.dataset.address ?? '');
  }

  let drag: Position | undefined,
    dragged = false;
  grid.onpointerdown = event => {
    dragged = false;
    if (
      event.button !== 0 ||
      event.pointerType === 'touch' ||
      event.target instanceof HTMLInputElement
    )
      return;
    const p = cellFrom(event.target);
    if (!p) return;
    if (event.shiftKey) {
      event.preventDefault();
      extend(p);
      dragged = true;
      return;
    }
    drag = p;
  };
  grid.onpointerover = event => {
    if (!drag || !(event.buttons & 1)) return;
    const p = cellFrom(event.target);
    if (!p || (!dragged && cellAt(p) === cellAt(drag))) return;
    if (!dragged) {
      finish(true);
      select(drag, { reveal: false });
      dragged = true;
    }
    extend(p);
  };
  const endDrag = () => {
    drag = undefined;
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  grid.onclick = event => {
    if (dragged) {
      dragged = false;
      return;
    }
    if (event.shiftKey) {
      const p = cellFrom(event.target);
      if (p) extend(p);
      return;
    }
    if (event.target === editing) return;
    const pos = cellFrom(event.target);
    if (pos) {
      finish(true);
      select(pos);
      if (!(event.target instanceof HTMLInputElement)) formatting?.show();
    }
  };
  grid.oncontextmenu = event => {
    const pos = cellFrom(event.target);
    if (!pos || !formatting || event.target === editing) return;
    event.preventDefault();
    finish(true);
    select(pos);
    formatting.show();
  };
  grid.ondblclick = event => {
    if (
      event.target instanceof Element &&
      event.target.closest('.spreadsheet-cell-checkbox')
    )
      return;
    if (cellFrom(event.target)) start();
  };
  viewport.onkeydown = event => {
    if (
      !readonly &&
      !options.compact &&
      (event.metaKey || event.ctrlKey) &&
      event.shiftKey &&
      event.key.toLowerCase() === 'v' &&
      event.target !== editing
    ) {
      event.preventDefault();
      event.stopPropagation();
      finish(true);
      openCsvPaste(surface, map, count => {
        status.textContent = I18n['com.affine.spreadsheet.csv.imported-many']({
          total: String(count),
        });
      });
      return;
    }
    if (
      event.target === editing ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    if (
      formatting &&
      (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
    ) {
      event.preventDefault();
      formatting.show(true);
      return;
    }
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      Tab: [event.shiftKey ? -1 : 1, 0],
    };
    const direction = directions[event.key];
    // Let the browser move focus out of the grid at either visible edge.
    if (
      event.key === 'Tab' &&
      !gridWindow.canTab(selection.column, direction[0])
    )
      return;
    if (direction) move(...direction, event.shiftKey && event.key !== 'Tab');
    else if (event.key === ' ' || event.key === 'Enter') {
      const checked = sheetCheckboxState(map, currentAddress());
      if (checked !== undefined)
        write(currentAddress(), checked ? 'FAUX' : 'VRAI');
      else if (event.key === 'Enter') start();
      else start(event.key);
    } else if (event.key === 'F2') start();
    else if (event.key === 'Backspace' || event.key === 'Delete')
      changeSelection('clear');
    else if (event.key.length === 1) start(event.key);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  viewport.oncopy = event => {
    if (event.target === editing || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', raw(currentAddress()));
  };

  viewport.onpaste = event => {
    if (event.target === editing || readonly || !event.clipboardData) return;
    const text = event.clipboardData.getData('text/plain');
    const startAt = coordinates(currentAddress());
    if (!startAt) return;
    const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
    const writes = new Map<string, string>();
    rows.slice(0, sheetRows - startAt.row).forEach((line, i) => {
      line
        .split('\t')
        .slice(0, sheetColumns - startAt.column)
        .forEach((value, j) => {
          writes.set(address(startAt.row + i, startAt.column + j), value);
        });
    });
    event.preventDefault();
    for (const [key, value] of writes) {
      if (isLinked(key) || !canEdit(key) || !canWrite(rules, key, value)) {
        status.textContent =
          I18n['com.affine.spreadsheet.invalid-value']() + ' ' + key;
        return;
      }
    }
    const paste = () => {
      for (const [key, value] of writes) setSheetCell(map, key, value, view);
    };
    editSheet(map, paste);
  };

  function updateLayout() {
    rules = sheetRules(map);
    merged = merges(map);
    filtered = hiddenRows(rules, calculate);
    gridWindow.invalidate(filtered);
    renderWindow();
  }
  const onSheetChange = (event: { keysChanged: Set<string> }) => {
    const keys = [...event.keysChanged];
    const changedCells = keys.some(key => coordinates(key));
    if (changedCells) calculate = calculateSheet(map, 'display');
    if (
      changedCells ||
      keys.some(isSheetCheckboxKey) ||
      keys.some(k => k.startsWith('authority:'))
    )
      refresh();
    if (
      keys.some(k => /^(merge|size|rule):/.test(k)) ||
      (changedCells && rules.some(r => r.kind === 'filter'))
    )
      updateLayout();
    if (keys.some(isCellStyleKey) || (changedCells && rules.length))
      refreshFormats();
  };
  const offProjection = onProjection(map, () => {
    // Discard linked drafts as soon as editing access disappears.
    if (editingAddress && isLinked(editingAddress) && !canEdit(editingAddress))
      finish(false);
    if (
      formulaEdited &&
      isLinked(currentAddress()) &&
      !canEdit(currentAddress())
    ) {
      formulaEdited = false;
      formulaInput.value = raw(currentAddress());
    }
    calculate = calculateSheet(map, 'display');
    if (rules.some(rule => rule.kind === 'filter')) updateLayout();
    refresh();
    refreshFormats();
  });
  map.observe(onSheetChange);
  updateLayout();
  const startAt = options.initialCell
    ? coordinates(options.initialCell)
    : undefined;
  const saved = options.savedViewport;
  const savedCell = saved && coordinates(saved.cell);
  if (!startAt && saved && savedCell) {
    viewport.scrollTop = saved.top;
    viewport.scrollLeft = saved.left;
    // Revealing the selection would undo the exact scroll offsets just restored.
    select(savedCell, { focus: false, reveal: false });
  } else {
    select(startAt ?? selection, { focus: false, align: Boolean(startAt) });
  }
  if (options.onViewportChange) {
    viewport.addEventListener('scroll', saveViewport, { passive: true });
  }
  return () => {
    viewport.removeEventListener('scroll', saveViewport);
    if (editing) finish(true);
    if (formulaEdited)
      write(
        currentAddress(),
        formulaInput.value,
        formulaOriginal,
        formulaDraft
      );
    window.removeEventListener('pointerup', endDrag);
    window.removeEventListener('pointercancel', endDrag);
    stopHistory?.();
    unregisterLibrary?.();
    offProjection();
    map.unobserve(onSheetChange);
    disposeCharts?.();
    gridWindow.dispose();
    chartDialog?.dispose();
    relationPicker?.dispose();
    formatting?.dispose();
    disposeFormula?.();
    host.replaceChildren();
  };
}
