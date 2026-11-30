// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import {
  mountSpreadsheetIntegrations,
  spreadsheetDragAttributes,
} from './integration';
import { sheetIsOpen, sheetLocation, sheetMap } from './model';

function editorFixture(markup: string) {
  const view = document.createElement('div');
  view.innerHTML = `<div data-anchor hidden></div><div>${markup}</div>`;
  document.body.append(view);
  const anchor = view.querySelector<HTMLElement>('[data-anchor]')!;
  const editor = { doc: { yDoc: new Doc() } };
  return { view, anchor, editor, map: sheetMap(editor) };
}

afterEach(() => document.body.replaceChildren());

describe('spreadsheet integrations', () => {
  it('creates a live reference from a native table cell and opens its address', async () => {
    const { view, anchor, editor, map } = editorFixture(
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
    const dispose = mountSpreadsheetIntegrations(
      anchor,
      editor,
      'page',
      false
    )!;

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

  it('drops the mode icon at the canvas pointer and retains placement and values', () => {
    const { view, anchor, editor, map } = editorFixture(
      '<affine-edgeless-root><div class="edgeless-background"></div></affine-edgeless-root>'
    );
    const listeners = new Set<() => void>();
    const viewport = {
      left: 0,
      top: 0,
      zoom: 1,
      offset: 0,
      toModelCoordFromClientCoord: (point: number[]) => point,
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
    Object.assign(view.querySelector('affine-edgeless-root')!, {
      gfx: { viewport },
    });
    map.set('A1', '4');
    const dispose = mountSpreadsheetIntegrations(
      anchor,
      editor,
      'edgeless',
      false
    )!;
    const canvas = view.querySelector('.edgeless-background')!;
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

    viewport.offset = 15;
    listeners.forEach(callback => callback());
    expect(transform()).toContain('translate(155px, 100px)');
    dispose();
    expect(listeners.size).toBe(0);
    map.set('A1', '8');
    const restored = mountSpreadsheetIntegrations(
      anchor,
      editor,
      'edgeless',
      false
    )!;
    expect(gridCell()?.textContent).toBe('8');
    expect(transform()).toContain('translate(155px, 100px)');
    icon.dispatchEvent(event('dragstart'));
    canvas.dispatchEvent(event('drop', 220, 180));
    icon.dispatchEvent(event('dragend'));
    expect(view.querySelectorAll('.spreadsheet-canvas-card')).toHaveLength(1);
    expect(transform()).toContain('translate(235px, 180px)');
    view
      .querySelector<HTMLButtonElement>(
        '[aria-label="Retirer le tableur du canevas"]'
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
});
