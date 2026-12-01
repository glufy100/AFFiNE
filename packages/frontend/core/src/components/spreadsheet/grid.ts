import { downloadBlob } from '@affine/core/utils/resource';

import { chartPrefix } from './chart-model';
import { type InsertChartImage, mountChartPanel } from './chart-panel';
import { applyCellStyle, isCellStyleKey } from './format';
import { mountFormatToolbar } from './format-toolbar';
import { mountFormulaCompletion } from './formula-completion';
import {
  address,
  coordinates,
  defaultViewKey,
  sheetCalculator,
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
  | 'output'
  | 'span'
  | 'input'
  | 'div'
  | 'table'
  | 'th'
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
  const selectedAddress = element('output', 'spreadsheet-address', 'A1');
  const formulaLabel = element('span', 'spreadsheet-fx', 'ƒx');
  const formulaInput = element('input');
  formulaInput.placeholder = 'Valeur ou formule';
  formulaInput.setAttribute('aria-label', 'Valeur ou formule');
  formulaInput.autocomplete = 'off';
  formulaInput.enterKeyHint = 'done';
  formulaInput.spellcheck = false;
  formulaInput.readOnly = readonly;
  formula.append(selectedAddress, formulaLabel, formulaInput);

  const viewport = element('div', 'spreadsheet-viewport');
  const grid = element('table', 'spreadsheet-grid');
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', 'Cellules du tableur');
  const header = grid.createTHead().insertRow();
  const corner = element('th', 'spreadsheet-corner');
  header.append(corner);
  for (let column = 0; column < sheetColumns; column++) {
    const heading = element('th', undefined, address(0, column).slice(0, 1));
    heading.scope = 'col';
    header.append(heading);
  }

  const cells: HTMLTableCellElement[] = [];
  const body = grid.createTBody();
  for (let row = 0; row < sheetRows; row++) {
    const tr = body.insertRow();
    const heading = element('th', 'spreadsheet-row-heading', String(row + 1));
    heading.scope = 'row';
    tr.append(heading);
    for (let column = 0; column < sheetColumns; column++) {
      const cell = tr.insertCell();
      const id = address(row, column);
      cell.dataset.address = id;
      cell.setAttribute('aria-label', id);
      cell.tabIndex = -1;
      cells.push(cell);
    }
  }
  viewport.append(grid);
  const footer = element(
    'footer',
    'spreadsheet-footer',
    '80 lignes · 26 colonnes · Flèches pour naviguer · Entrée pour modifier'
  );
  let selection = 0;
  let formulaEdited = false;
  let editing: HTMLInputElement | null = null;
  let editingAddress: string | null = null;
  let disposeCompletion: (() => void) | undefined;
  let calculate = sheetCalculator(key => map.get(key));
  const currentCell = () => cells[selection];
  const currentAddress = () =>
    address(Math.floor(selection / sheetColumns), selection % sheetColumns);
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
        options.insertChartImage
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
    calculate = sheetCalculator(key => map.get(key));
    for (const cell of cells) {
      const id = cell.dataset.address;
      if (!id) continue;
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
    for (const cell of cells) {
      const id = cell.dataset.address;
      if (id) applyCellStyle(cell, map, id);
    }
    formatting?.refresh();
  }

  function write(key: string, value: string) {
    if (readonly || value === raw(key)) return;
    if (value === '') map.delete(key);
    else map.set(key, value);
  }

  function select(index: number, focus = true) {
    currentCell().tabIndex = -1;
    currentCell().removeAttribute('aria-selected');
    selection = index;
    currentCell().tabIndex = 0;
    currentCell().setAttribute('aria-selected', 'true');
    selectedAddress.textContent = currentAddress();
    formulaInput.value = raw(currentAddress());
    formatting?.refresh();
    if (focus) currentCell().focus();
  }

  function move(columns: number, rows: number) {
    const row = Math.min(
      sheetRows - 1,
      Math.max(0, Math.floor(selection / sheetColumns) + rows)
    );
    const col = Math.min(
      sheetColumns - 1,
      Math.max(0, (selection % sheetColumns) + columns)
    );
    select(row * sheetColumns + col);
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
    editingAddress = currentAddress();
    const input = element('input', 'spreadsheet-cell-entry');
    input.value = initial ?? raw(editingAddress);
    input.setAttribute('aria-label', `Modifier ${editingAddress}`);
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.spellcheck = false;
    editing = input;
    applyCellStyle(input, map, editingAddress);
    currentCell().replaceChildren(input);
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
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
    if (initial?.startsWith('=')) input.dispatchEvent(new Event('input'));
  }

  formula.onsubmit = event => {
    event.preventDefault();
    if (formulaEdited) write(currentAddress(), formulaInput.value);
    formulaEdited = false;
    move(0, 1);
  };
  formulaInput.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Escape') {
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
      select(pos.row * sheetColumns + pos.column);
    }
  };
  grid.ondblclick = event => {
    if (cellFrom(event.target)) start();
  };
  grid.onkeydown = event => {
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
      (event.shiftKey ? selection === 0 : selection === cells.length - 1)
    )
      return;
    if (direction) move(...direction);
    else if (event.key === 'Enter' || event.key === 'F2') start();
    else if (event.key === 'Backspace' || event.key === 'Delete')
      write(currentAddress(), '');
    else if (event.key.length === 1) start(event.key);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  grid.oncopy = event => {
    if (event.target === editing || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', raw(currentAddress()));
  };

  grid.onpaste = event => {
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
    const used = cells
      .map(cell => cell.dataset.address ?? '')
      .filter(id => raw(id) !== '')
      .flatMap(id => coordinates(id) ?? []);
    const lastRow = Math.max(0, ...used.map(cell => cell.row));
    const lastColumn = Math.max(0, ...used.map(cell => cell.column));
    const lines = Array.from({ length: lastRow + 1 }, (_, row) =>
      Array.from(
        { length: lastColumn + 1 },
        (_, column) =>
          '"' + calculate(address(row, column)).replaceAll('"', '""') + '"'
      ).join(';')
    );
    downloadBlob(
      new Blob(['\ufeff', lines.join('\r\n')], {
        type: 'text/csv;charset=utf-8',
      }),
      'Tableur.csv'
    ).catch(() => {
      footer.textContent = 'Export CSV impossible.';
    });
  };

  const onSheetChange = (event: { keysChanged: Set<string> }) => {
    const keys = [...event.keysChanged];
    const changedCells = keys.some(key => coordinates(key));
    if (changedCells || keys.includes(defaultViewKey)) refresh();
    if (keys.some(isCellStyleKey)) refreshFormats();
    if (changedCells || keys.some(key => key.startsWith(chartPrefix)))
      charts?.refresh();
  };
  map.observe(onSheetChange);
  refresh();
  refreshFormats();
  charts?.refresh();
  const startAt = options.initialCell && coordinates(options.initialCell);
  select(startAt ? startAt.row * sheetColumns + startAt.column : 0, false);
  if (startAt) {
    viewport.scrollTop = Math.max(
      0,
      currentCell().offsetTop - header.offsetHeight
    );
    viewport.scrollLeft = Math.max(
      0,
      currentCell().offsetLeft - corner.getBoundingClientRect().width
    );
  }
  return () => {
    if (editing) finish(true);
    if (formulaEdited) write(currentAddress(), formulaInput.value);
    map.unobserve(onSheetChange);
    disposeFormula?.();
    host.replaceChildren();
  };
}
