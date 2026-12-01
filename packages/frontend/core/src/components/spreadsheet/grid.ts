import { downloadBlob } from '@affine/core/utils/resource';

import { chartPrefix } from './chart-model';
import { type InsertChartImage, mountChartPanel } from './chart-panel';
import { applyCellStyle, isCellStyleKey } from './format';
import { mountFormatToolbar } from './format-toolbar';
import { mountFormulaCompletion } from './formula-completion';
import { createGridWindow } from './grid-window';
import {
  address,
  calculateSheet,
  coordinates,
  defaultViewKey,
  sheetColumns,
  type SheetMap,
  sheetRows,
} from './model';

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

export function mountSpreadsheet(
  host: HTMLElement,
  map: SheetMap,
  readonly: boolean,
  options: {
    compact?: boolean;
    initialCell?: string;
    insertChartImage?: InsertChartImage;
    placeChart?: (key: string) => void;
  } = {}
) {
  const surface = element('section', 'affine-prototype-spreadsheet');
  surface.setAttribute('aria-label', 'Tableur du document');

  const controls = element('header', 'spreadsheet-controls');
  const title = element('h2', 'spreadsheet-title', 'Tableur');
  const openDefault = element('button', 'spreadsheet-action');
  openDefault.type = 'button';
  openDefault.disabled = readonly;
  openDefault.title = 'Choisir la vue à l’ouverture du document';
  openDefault.onclick = () => {
    if (map.get(defaultViewKey) === 'sheet') map.delete(defaultViewKey);
    else map.set(defaultViewKey, 'sheet');
  };
  const exportCsv = element('button', 'spreadsheet-action', 'Exporter CSV');
  exportCsv.type = 'button';
  controls.append(title, openDefault, exportCsv);

  const formula = element('form', 'spreadsheet-formula');
  const selectedAddress = element('input', 'spreadsheet-address');
  selectedAddress.value = 'A1';
  selectedAddress.title = 'Aller à une cellule';
  selectedAddress.setAttribute('aria-label', 'Aller à une cellule');
  selectedAddress.maxLength = 10;
  selectedAddress.autocomplete = 'off';
  selectedAddress.spellcheck = false;
  selectedAddress.enterKeyHint = 'go';
  const formulaLabel = element('span', 'spreadsheet-fx', 'ƒx');
  const formulaInput = element('input');
  formulaInput.placeholder = 'Valeur ou formule';
  formulaInput.setAttribute('aria-label', 'Valeur ou formule');
  formulaInput.autocomplete = 'off';
  formulaInput.enterKeyHint = 'done';
  formulaInput.spellcheck = false;
  formulaInput.readOnly = readonly;
  formula.append(selectedAddress, formulaLabel, formulaInput);

  const gridWindow = createGridWindow(renderWindow);
  const { viewport, grid, cells } = gridWindow;
  const footer = element(
    'footer',
    'spreadsheet-footer',
    '1 048 576 lignes · 16 384 colonnes · A1 à XFD1048576'
  );
  let selection = { row: 0, column: 0 };
  let formulaEdited = false;
  let editing: HTMLInputElement | null = null;
  let editingAddress: string | null = null;
  let disposeCompletion: (() => void) | undefined;
  let calculate = calculateSheet(map);
  const currentAddress = () => address(selection.row, selection.column);
  const currentCell = () => cells.get(currentAddress());
  const raw = (key: string) => map.get(key) ?? '';

  const formatting =
    readonly || options.compact
      ? null
      : mountFormatToolbar(map, currentAddress);
  const charts = options.compact
    ? null
    : mountChartPanel(
        map,
        readonly,
        key => calculate(key),
        options.insertChartImage,
        options.placeChart
      );
  if (!options.compact) surface.append(controls);
  if (formatting) surface.append(formatting.toolbar);
  surface.append(formula, viewport);
  if (charts) surface.append(charts.panel);
  if (!options.compact) surface.append(footer);
  const disposeFormula = readonly
    ? undefined
    : mountFormulaCompletion(surface, formulaInput);
  host.replaceChildren(surface);

  function refresh() {
    for (const [id, cell] of cells) {
      if (id === editingAddress) continue;
      const value = calculate(id);
      if (cell.textContent === value && cell.title === value) continue;
      cell.textContent = value;
      cell.title = value;
      cell.setAttribute('aria-label', value ? `${id}, ${value}` : id);
    }
    if (document.activeElement !== formulaInput)
      formulaInput.value = raw(currentAddress());
    const isDefault = map.get(defaultViewKey) === 'sheet';
    openDefault.textContent = isDefault
      ? '✓ Vue par défaut'
      : 'Ouvrir par défaut';
    openDefault.setAttribute('aria-pressed', String(isDefault));
  }

  function refreshFormats() {
    for (const [id, cell] of cells) applyCellStyle(cell, map, id);
    formatting?.refresh();
  }

  function write(key: string, value: string) {
    if (readonly || value === raw(key)) return;
    if (value === '') map.delete(key);
    else map.set(key, value);
  }

  function paintSelection() {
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

  function select(position: typeof selection, focus = true, align = false) {
    const previous = currentCell();
    if (previous) {
      previous.tabIndex = -1;
      previous.removeAttribute('aria-selected');
    }
    selection = position;
    selectedAddress.value = currentAddress();
    formulaInput.value = raw(currentAddress());
    gridWindow.reveal(position.row, position.column, align);
    renderWindow();
    paintSelection();
    formatting?.refresh();
    if (focus) (currentCell() ?? viewport).focus({ preventScroll: true });
  }

  function move(columns: number, rows: number) {
    select({
      row: Math.min(sheetRows - 1, Math.max(0, selection.row + rows)),
      column: Math.min(
        sheetColumns - 1,
        Math.max(0, selection.column + columns)
      ),
    });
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
    if (save) write(key, value);
    refresh();
  }

  function start(initial?: string) {
    if (readonly || editing) return;
    if (!currentCell()) select(selection, false);
    const cell = currentCell();
    if (!cell) return;
    editingAddress = currentAddress();
    const input = element('input', 'spreadsheet-cell-entry');
    input.value = initial ?? raw(editingAddress);
    input.setAttribute('aria-label', `Modifier ${editingAddress}`);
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
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
        select(selection);
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const step = event.shiftKey ? -1 : 1;
        finish(true);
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
      const position = coordinates(selectedAddress.value.trim().toUpperCase());
      if (!position) {
        selectedAddress.setCustomValidity(
          'Saisis une adresse comprise entre A1 et XFD1048576.'
        );
        selectedAddress.reportValidity();
        return;
      }
      select(position, true, true);
      return;
    }
    if (formulaEdited) write(currentAddress(), formulaInput.value);
    formulaEdited = false;
    move(0, 1);
  };
  selectedAddress.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      formula.requestSubmit();
    }
  };
  selectedAddress.oninput = () => selectedAddress.setCustomValidity('');
  selectedAddress.onfocus = () => selectedAddress.select();
  selectedAddress.onblur = () => {
    selectedAddress.setCustomValidity('');
    selectedAddress.value = currentAddress();
  };

  formulaInput.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Enter' && !event.isComposing) {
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
    formulaEdited = true;
  };
  formulaInput.onblur = () => {
    if (formulaEdited) write(currentAddress(), formulaInput.value);
    formulaEdited = false;
  };
  formulaInput.onfocus = () => {
    formulaInput.value = raw(currentAddress());
  };

  function cellFrom(target: EventTarget | null) {
    const node =
      target instanceof Element ? target.closest('td[data-address]') : null;
    return coordinates((node as HTMLElement | null)?.dataset.address ?? '');
  }

  grid.onclick = event => {
    if (event.target === editing) return;
    const pos = cellFrom(event.target);
    if (pos) {
      finish(true);
      select(pos);
    }
  };
  grid.ondblclick = event => {
    if (cellFrom(event.target)) start();
  };
  viewport.onkeydown = event => {
    if (
      event.target === editing ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      Tab: [event.shiftKey ? -1 : 1, 0],
    };
    const direction = directions[event.key];
    if (
      event.key === 'Tab' &&
      (event.shiftKey
        ? selection.row === 0 && selection.column === 0
        : selection.row === sheetRows - 1 &&
          selection.column === sheetColumns - 1)
    )
      return;
    if (event.key === 'Tab') {
      const next =
        selection.row * sheetColumns +
        selection.column +
        (event.shiftKey ? -1 : 1);
      select({
        row: Math.floor(next / sheetColumns),
        column: next % sheetColumns,
      });
    } else if (direction) move(...direction);
    else if (event.key === 'Enter' || event.key === 'F2') start();
    else if (event.key === 'Backspace' || event.key === 'Delete')
      write(currentAddress(), '');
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
    const paste = () =>
      rows.slice(0, sheetRows - startAt.row).forEach((line, i) => {
        line
          .split('\t')
          .slice(0, sheetColumns - startAt.column)
          .forEach((value, j) => {
            write(address(startAt.row + i, startAt.column + j), value);
          });
      });
    event.preventDefault();
    if (map.doc) map.doc.transact(paste);
    else paste();
  };

  exportCsv.onclick = () => {
    const used: { id: string; row: number; column: number }[] = [];
    let lastRow = 0;
    let lastColumn = 0;
    for (const id of map.keys()) {
      const position = coordinates(id);
      if (!position) continue;
      used.push({ id, ...position });
      lastRow = Math.max(lastRow, position.row);
      lastColumn = Math.max(lastColumn, position.column);
    }
    const quote = (text: string) => '"' + text.replaceAll('"', '""') + '"';
    const sparse = (lastRow + 1) * (lastColumn + 1) > 250_000;
    const lines = sparse
      ? [
          'Cellule;Valeur',
          ...used
            .sort((a, b) => a.row - b.row || a.column - b.column)
            .map(({ id }) => id + ';' + quote(calculate(id))),
        ]
      : Array.from({ length: lastRow + 1 }, (_, row) =>
          Array.from({ length: lastColumn + 1 }, (_, column) =>
            quote(calculate(address(row, column)))
          ).join(';')
        );
    downloadBlob(
      new Blob(['\ufeff', lines.join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
      sparse ? 'Tableur-cellules.csv' : 'Tableur.csv'
    ).catch(() => {
      footer.textContent = 'Export CSV impossible.';
    });
  };

  const onSheetChange = (event: { keysChanged: Set<string> }) => {
    const keys = [...event.keysChanged];
    const changedCells = keys.some(key => coordinates(key));
    if (changedCells) calculate = calculateSheet(map);
    if (changedCells || keys.includes(defaultViewKey)) refresh();
    if (keys.some(isCellStyleKey)) refreshFormats();
    if (changedCells || keys.some(key => key.startsWith(chartPrefix)))
      charts?.refresh();
  };
  map.observe(onSheetChange);
  charts?.refresh();
  const startAt = options.initialCell && coordinates(options.initialCell);
  select(startAt || selection, false, !!startAt);
  return () => {
    if (editing) finish(true);
    if (formulaEdited) write(currentAddress(), formulaInput.value);
    map.unobserve(onSheetChange);
    gridWindow.dispose();
    disposeFormula?.();
    host.replaceChildren();
  };
}
