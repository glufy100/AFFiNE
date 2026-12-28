// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { placeCanvasChart } from './canvas-charts';
import type { CanvasViewport } from './canvas-layout';
import { NotesChartView } from './chart-view';
import {
  mountCanvasIntegrations,
  mountTableReferences,
  spreadsheetDragAttributes,
} from './integration';
import { registerCellWriter } from './live-values';
import { sheetIsOpen, sheetLocation, sheetMap } from './model';

vi.unstubAllGlobals();
customElements.define('affine-chart-view', NotesChartView);

function editorFixture(markup: string) {
  const view = document.createElement('div');
  view.innerHTML = markup;
  document.body.append(view);
  const editor = { doc: { yDoc: new Doc() } };
  return { view, editor, map: sheetMap(editor) };
}

afterEach(() => document.body.replaceChildren());

describe('spreadsheet integrations', () => {
  it('creates a live reference from a native table cell and opens its address', async () => {
    const { view, editor, map } = editorFixture(
      '<affine-page-root><affine-table><affine-table-cell></affine-table-cell></affine-table></affine-page-root>'
    );
    let raw = '';
    const tableCell = view.querySelector('affine-table-cell')!;
    const td = document.createElement('td');
    const richText = document.createElement('rich-text');
    td.append(richText);
    tableCell.append(td);
    Object.assign(tableCell, {
      text: {
        get length() {
          return raw.length;
        },
        toString: () => raw,
        replace: (_index: number, _length: number, value: string) => {
          raw = value;
          richText.textContent = raw;
        },
      },
    });
    map.set('A1', '8');
    map.set('C4', '=A1*2');
    const dispose = mountTableReferences(
      view.querySelector<HTMLElement>('affine-table')!,
      editor,
      false
    );

    tableCell.dispatchEvent(new Event('pointerover', { bubbles: true }));
    view
      .querySelector<HTMLButtonElement>('.spreadsheet-reference-edit')!
      .click();
    const picker = view.querySelector<HTMLDialogElement>('dialog')!;
    expect(picker.open).toBe(true);
    picker.querySelector('input')!.value = 'c4';
    picker
      .querySelector<HTMLFormElement>('form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    expect(raw).toBe('=TABLEUR(C4)');

    const preview = () =>
      view.querySelector<HTMLButtonElement>('.spreadsheet-reference-value');
    await vi.waitFor(() => expect(preview()?.textContent).toBe('16'));
    map.set('A1', '12');
    await vi.waitFor(() => expect(preview()?.textContent).toBe('24'));
    preview()!.click();
    expect(sheetIsOpen(editor)).toBe(true);
    expect(sheetLocation(editor)).toBe('C4');
    dispose();
    expect(preview()).toBeNull();
    expect(raw).toBe('=TABLEUR(C4)');
  });

  it('edits a literal sheet reference from a native note table and uses its stable identity', async () => {
    const { view, editor, map } = editorFixture(
      '<affine-table data-block-id="table"><affine-table-cell></affine-table-cell></affine-table>'
    );
    const nativeEditor = { doc: { ...editor.doc, id: 'page' } };
    const table = view.querySelector<HTMLElement>('affine-table')!;
    const tableCell = table.querySelector('affine-table-cell')!;
    const td = document.createElement('td');
    td.dataset.rowId = 'row';
    td.dataset.columnId = 'column';
    tableCell.append(td);
    Object.assign(tableCell, { text: { toString: () => '=TABLEUR(A1)' } });
    map.set('A1', '10');
    const writer = vi.fn(async (cell: string, value: string) => {
      map.set(cell, value);
      return true;
    });
    const unregister = registerCellWriter(map, {
      canWrite: () => true,
      authority: () => ({ selected: false, editable: true }),
      setAuthority: async () => true,
      write: writer,
    });
    const dispose = mountTableReferences(table, nativeEditor, false);
    try {
      table
        .querySelector<HTMLButtonElement>('.spreadsheet-reference-value')!
        .click();
      const dialog =
        document.querySelector<HTMLDialogElement>('dialog[aria-label]')!;
      expect(dialog.open).toBe(true);
      dialog.querySelector('input')!.value = '24';
      dialog
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { cancelable: true }));
      await vi.waitFor(() =>
        expect(writer).toHaveBeenCalledWith(
          'A1',
          '24',
          '10',
          'page',
          expect.any(Function),
          'table-reference:' + JSON.stringify(['table', 'row', 'column'])
        )
      );
      await vi.waitFor(() =>
        expect(
          table.querySelector('.spreadsheet-reference-value')?.textContent
        ).toBe('24')
      );
      expect(sheetIsOpen(nativeEditor)).toBe(false);
    } finally {
      dispose();
      unregister();
    }
  });

  it('drops the mode icon at the canvas pointer and retains placement and values', () => {
    const { view, editor, map } = editorFixture(
      '<affine-edgeless-root><div class="edgeless-background"></div></affine-edgeless-root>'
    );
    const listeners = new Set<() => void>();
    const viewport: CanvasViewport & { offset: number } = {
      left: 0,
      top: 0,
      zoom: 1,
      offset: 0,
      toModelCoordFromClientCoord: point => point,
      toViewCoord(x: number, y: number) {
        return [x + this.offset, y];
      },
      viewportUpdated: {
        subscribe(callback: () => void) {
          listeners.add(callback);
          return { unsubscribe: () => listeners.delete(callback) };
        },
      },
    };
    const canvas = view.querySelector<HTMLElement>('.edgeless-background')!;
    map.set('A1', '4');
    const dispose = mountCanvasIntegrations(canvas, viewport, editor, false);
    const icon = document.createElement('button');
    const dragHandle = spreadsheetDragAttributes(editor);
    icon.draggable = dragHandle.draggable;
    icon.addEventListener('dragstart', dragHandle.onDragStart);
    icon.addEventListener('dragend', dragHandle.onDragEnd);
    view.prepend(icon);

    const transfer = new DataTransfer();
    const event = (type: string, clientX = 0, clientY = 0) =>
      Object.assign(
        new MouseEvent(type, {
          clientX,
          clientY,
          bubbles: true,
          cancelable: true,
        }),
        { dataTransfer: transfer }
      );
    const gridCell = () => view.querySelector('[data-address="A1"]');
    const transform = () =>
      view.querySelector<HTMLElement>('.spreadsheet-canvas-card')?.style
        .transform;
    expect(gridCell()).toBeNull();
    icon.click();
    expect(gridCell()).toBeNull();
    expect(canvas.dispatchEvent(event('drop', 140, 100))).toBe(true);

    icon.dispatchEvent(event('dragstart'));
    expect(canvas.dispatchEvent(event('dragover', 140, 100))).toBe(false);
    icon.dispatchEvent(event('dragend'));
    expect(canvas.dispatchEvent(event('drop', 140, 100))).toBe(true);

    icon.dispatchEvent(event('dragstart'));
    expect(canvas.dispatchEvent(event('drop', 140, 100))).toBe(false);
    icon.dispatchEvent(event('dragend'));
    expect(gridCell()?.textContent).toBe('4');
    expect(transform()).toContain('translate(140px, 100px)');
    const grip = view.querySelector<HTMLButtonElement>(
      '.spreadsheet-canvas-grip'
    )!;
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(transform()).toContain('translate(152px, 100px)');
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));

    viewport.offset = 15;
    listeners.forEach(callback => callback());
    expect(transform()).toContain('translate(155px, 100px)');
    dispose();
    expect(listeners.size).toBe(0);
    map.set('A1', '8');
    const restored = mountCanvasIntegrations(canvas, viewport, editor, false);
    expect(gridCell()?.textContent).toBe('8');
    expect(transform()).toContain('translate(155px, 100px)');
    icon.dispatchEvent(event('dragstart'));
    canvas.dispatchEvent(event('drop', 220, 180));
    icon.dispatchEvent(event('dragend'));
    expect(view.querySelectorAll('.spreadsheet-canvas-card')).toHaveLength(1);
    expect(transform()).toContain('translate(235px, 180px)');
    view
      .querySelector<HTMLButtonElement>(
        '[aria-label="Remove spreadsheet from canvas"]'
      )!
      .click();
    expect(gridCell()).toBeNull();
    expect(map.get('A1')).toBe('8');

    const hitTest = vi
      .spyOn(document, 'elementFromPoint')
      .mockReturnValue(canvas);
    const point = (clientX: number, clientY: number) => ({
      currentTarget: icon,
      isPrimary: true,
      pointerId: 7,
      pointerType: 'touch',
      clientX,
      clientY,
    });
    const click = new MouseEvent('click', { detail: 1, cancelable: true });
    dragHandle.onPointerDown(point(5, 5));
    dragHandle.onPointerUp(point(6, 6));
    dragHandle.onClickCapture(click);
    expect(gridCell()).toBeNull();
    expect(click.defaultPrevented).toBe(false);

    dragHandle.onPointerDown(point(5, 5));
    dragHandle.onPointerMove(point(160, 190));
    expect(icon.dataset.spreadsheetTouchDragging).toBe('true');
    dragHandle.onPointerUp(point(160, 190));
    dragHandle.onClickCapture(click);
    expect(click.defaultPrevented).toBe(true);
    expect(icon.dataset.spreadsheetTouchDragging).toBeUndefined();
    expect(transform()).toContain('translate(175px, 190px)');
    expect(gridCell()?.textContent).toBe('8');
    hitTest.mockRestore();
    restored();
  });
  it('moves a live chart on the canvas and keeps its placement across remounts', async () => {
    const { view, editor, map } = editorFixture(
      '<affine-edgeless-root><div class="edgeless-background"></div></affine-edgeless-root>'
    );
    const canvas = view.querySelector<HTMLElement>('.edgeless-background')!;
    const viewport: CanvasViewport = {
      left: 0,
      top: 0,
      zoom: 2,
      toModelCoordFromClientCoord: ([x, y]: [number, number]) => [x / 2, y / 2],
      toViewCoord: (x: number, y: number) => [x * 2, y * 2],
      viewportUpdated: { subscribe: () => ({ unsubscribe() {} }) },
    };
    map.set('XFD1048576', '6');
    map.set(
      'chart:test',
      JSON.stringify({
        kind: 'range',
        options: {
          title: 'Budget',
          type: 'bar',
          labels: '',
          values: 'XFD1048576',
        },
      })
    );
    placeCanvasChart(map, 'chart:test', [220, 140]);
    const dispose = mountCanvasIntegrations(canvas, viewport, editor, false);
    const card = () =>
      view.querySelector<HTMLElement>('.spreadsheet-canvas-chart');
    expect(card()?.style.transform).toBe('translate(0px, 0px) scale(2)');
    const chartView = () => card()!.querySelector('affine-chart-view')!;
    await chartView().updateComplete;
    expect(card()?.hasAttribute('contenteditable')).toBe(false);
    expect(card()?.style.userSelect).toBe('text');
    expect(chartView().style.userSelect).toBe('text');
    const bubbled = vi.fn();
    canvas.addEventListener('beforeinput', bubbled);
    const dataTab =
      chartView().shadowRoot!.querySelector<HTMLButtonElement>('#tab-data')!;
    dataTab.click();
    await chartView().updateComplete;
    const dataInput = chartView().shadowRoot!.querySelector<HTMLInputElement>(
      'input[aria-label="Value · XFD1048576"]'
    )!;
    expect(dataInput).toBeTruthy();
    const inputEvent = new Event('beforeinput', {
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    expect(dataInput.dispatchEvent(inputEvent)).toBe(true);
    expect(bubbled).not.toHaveBeenCalled();
    chartView()
      .shadowRoot!.querySelector<HTMLButtonElement>('#tab-chart')!
      .click();
    await chartView().updateComplete;
    expect(
      chartView().shadowRoot?.querySelector('svg[role="group"]')?.textContent
    ).toContain('XFD1048576 · 6');
    const handle = chartView().shadowRoot!.querySelector<HTMLButtonElement>(
      '.spreadsheet-chart-move'
    )!;
    const event = (type: string, clientX: number, clientY: number) =>
      new PointerEvent(type, {
        pointerId: 7,
        button: 0,
        clientX,
        clientY,
        bubbles: true,
        cancelable: true,
      });
    handle.dispatchEvent(event('pointerdown', 10, 10));
    handle.dispatchEvent(event('pointermove', 60, 80));
    handle.dispatchEvent(event('pointerup', 60, 80));
    expect(card()?.style.transform).toBe('translate(50px, 70px) scale(2)');
    map.set('XFD1048576', '12');
    await chartView().updateComplete;
    expect(
      chartView().shadowRoot?.querySelector('svg[role="group"]')?.textContent
    ).toContain('XFD1048576 · 12');
    dispose();
    const restore = mountCanvasIntegrations(canvas, viewport, editor, false);
    expect(card()?.style.transform).toBe('translate(50px, 70px) scale(2)');
    await chartView().updateComplete;
    chartView()
      .shadowRoot?.querySelector<HTMLButtonElement>(
        '[aria-label="Remove chart from canvas"]'
      )
      ?.click();
    expect(card()).toBeNull();
    expect(map.has('chart:test')).toBe(true);
    restore();
    editor.doc.yDoc.destroy();
  });
});
