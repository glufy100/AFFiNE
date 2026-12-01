import { address, columnName, sheetColumns, sheetRows } from './model';

const columnWidth = 112;
const rowHeader = 67;
const scrollHeight = 8_000_000;
const scrollWidth = rowHeader + sheetColumns * columnWidth;

function axis(total: number, count: number, length: number, visible: number) {
  const maxStart = total - count;
  const limit = Math.max(1, length - visible);
  return {
    start: (offset: number) =>
      Math.max(0, Math.min(maxStart, Math.round((offset * maxStart) / limit))),
    offset: (position: number) =>
      (Math.max(0, Math.min(maxStart, position)) * limit) / maxStart,
  };
}

export function createGridWindow(onWindowChange: () => void) {
  const viewport = document.createElement('div');
  viewport.className = 'spreadsheet-viewport';
  viewport.tabIndex = 0;
  viewport.setAttribute('aria-label', 'Défilement du tableur');
  const area = document.createElement('div');
  area.className = 'spreadsheet-grid-area';
  area.style.width = `${scrollWidth}px`;
  area.style.height = `${scrollHeight}px`;
  const grid = document.createElement('table');
  grid.className = 'spreadsheet-grid';
  grid.setAttribute('role', 'grid');
  grid.setAttribute('aria-label', 'Cellules du tableur');
  grid.setAttribute('aria-rowcount', String(sheetRows + 1));
  grid.setAttribute('aria-colcount', String(sheetColumns + 1));
  area.append(grid);
  viewport.append(area);
  const header = grid.createTHead();
  const body = grid.createTBody();
  const cells = new Map<string, HTMLTableCellElement>();
  let signature = '';
  let firstRow = 0;
  let firstColumn = 0;

  function dimensions() {
    const rowHeight = window.matchMedia('(max-width: 600px)').matches ? 36 : 28;
    // A scroll track can temporarily contribute its full size to an
    // unconstrained editor panel. The page can never display that many cells.
    const height = Math.min(
      viewport.clientHeight || 560,
      window.innerHeight || 560
    );
    const width = Math.min(
      viewport.clientWidth || 900,
      window.innerWidth || 900
    );
    const visibleRows = Math.max(
      1,
      Math.ceil((height - rowHeight) / rowHeight)
    );
    const visibleColumns = Math.max(
      1,
      Math.ceil((width - rowHeader) / columnWidth)
    );
    return {
      visibleRows,
      visibleColumns,
      vertical: axis(sheetRows, visibleRows, scrollHeight, height),
      horizontal: axis(sheetColumns, visibleColumns, scrollWidth, width),
    };
  }

  function render(beforeReplace: () => void) {
    const { visibleRows, visibleColumns, vertical, horizontal } = dimensions();
    firstRow = vertical.start(viewport.scrollTop);
    firstColumn = horizontal.start(viewport.scrollLeft);
    const lastRow = Math.min(sheetRows, firstRow + visibleRows + 1);
    const lastColumn = Math.min(sheetColumns, firstColumn + visibleColumns + 1);
    const next = `${firstRow}:${firstColumn}:${lastRow}:${lastColumn}`;
    if (signature === next) return false;
    beforeReplace();
    signature = next;
    header.replaceChildren();
    body.replaceChildren();
    cells.clear();
    const top = header.insertRow();
    top.setAttribute('aria-rowindex', '1');
    const corner = document.createElement('th');
    corner.className = 'spreadsheet-corner';
    top.append(corner);
    for (let column = firstColumn; column < lastColumn; column++) {
      const entry = document.createElement('th');
      entry.scope = 'col';
      entry.setAttribute('aria-colindex', String(column + 2));
      entry.textContent = columnName(column);
      top.append(entry);
    }
    for (let row = firstRow; row < lastRow; row++) {
      const line = body.insertRow();
      line.setAttribute('aria-rowindex', String(row + 2));
      const heading = document.createElement('th');
      heading.className = 'spreadsheet-row-heading';
      heading.scope = 'row';
      heading.textContent = String(row + 1);
      line.append(heading);
      for (let column = firstColumn; column < lastColumn; column++) {
        const cell = line.insertCell();
        const id = address(row, column);
        cell.dataset.address = id;
        cell.setAttribute('aria-label', id);
        cell.setAttribute('aria-colindex', String(column + 2));
        cell.tabIndex = -1;
        cells.set(id, cell);
      }
    }
    return true;
  }

  function reveal(row: number, column: number, align = false) {
    const { visibleRows, visibleColumns, vertical, horizontal } = dimensions();
    const top = vertical.start(viewport.scrollTop);
    const left = horizontal.start(viewport.scrollLeft);
    if (align || row < top) viewport.scrollTop = vertical.offset(row);
    else if (row >= top + visibleRows) {
      viewport.scrollTop = vertical.offset(row - visibleRows + 1);
    }
    if (align || column < left) viewport.scrollLeft = horizontal.offset(column);
    else if (column >= left + visibleColumns) {
      viewport.scrollLeft = horizontal.offset(column - visibleColumns + 1);
    }
  }

  let pending = 0;
  function schedule() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      onWindowChange();
    });
  }
  viewport.addEventListener('scroll', schedule, { passive: true });
  const observer = new ResizeObserver(schedule);
  observer.observe(viewport);

  return {
    viewport,
    grid,
    cells,
    render,
    reveal,
    dispose: () => {
      observer.disconnect();
      viewport.removeEventListener('scroll', schedule);
      cancelAnimationFrame(pending);
    },
  };
}
