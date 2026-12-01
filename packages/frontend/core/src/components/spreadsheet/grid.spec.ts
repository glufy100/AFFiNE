// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { mountSpreadsheet } from './grid';
import { defaultViewKey, sheetMap } from './model';

describe('spreadsheet grid', () => {
  it('updates formulas and retains values when the view is mounted again', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const map = sheetMap({ doc: { yDoc: new Doc() } });
    const dispose = mountSpreadsheet(host, map, false);
    const cell = (address: string) =>
      host.querySelector<HTMLElement>(`[data-address="${address}"]`)!;
    const field = host.querySelector<HTMLInputElement>(
      'input[aria-label="Valeur ou formule"]'
    )!;
    const submit = (address: string, value: string) => {
      cell(address).click();
      field.focus();
      field.value = value;
      field.dispatchEvent(new Event('input'));
      field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
    };

    submit('A1', '3');
    submit('A2', '7');
    submit('A3', '=SOMME(A1:A2)');
    expect(cell('A3').textContent).toBe('10');
    expect(map.get('A3')).toBe('=SOMME(A1:A2)');

    host.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click();
    expect(map.get(defaultViewKey)).toBe('sheet');
    dispose();

    const cleanup = mountSpreadsheet(host, map, true);
    expect(cell('A3').textContent).toBe('10');
    expect(
      host.querySelector<HTMLInputElement>(
        'input[aria-label="Valeur ou formule"]'
      )?.readOnly
    ).toBe(true);
    cleanup();
    host.remove();
  });
  it('completes functions with the keyboard, preserves styles, and updates linked charts', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Doc();
    const map = sheetMap({ doc: { yDoc: doc } });
    map.set('A1', 'Jan');
    map.set('A2', 'Fév');
    map.set('B1', '4');
    const dispose = mountSpreadsheet(host, map, false);
    try {
      const field = host.querySelector<HTMLInputElement>(
        'input[aria-label="Valeur ou formule"]'
      )!;
      const cell = (address: string) =>
        host.querySelector<HTMLElement>(`[data-address="${address}"]`)!;
      const button = (text: string) =>
        [...host.querySelectorAll('button')].find(
          item => item.textContent === text
        )!;
      const enter = (value: string) => {
        field.value = value;
        field.setSelectionRange(value.length, value.length);
        field.dispatchEvent(new Event('input'));
      };
      cell('B2').click();
      field.focus();
      enter('=SO');
      expect(host.querySelector('[role="option"]')?.textContent).toContain(
        'SOMME'
      );
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', cancelable: true })
      );
      expect(field.value).toBe('=SOMME()');
      expect(field.selectionStart).toBe(7);
      enter('=SOMME(B1;B1)');
      field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(cell('B2').textContent).toBe('8');

      cell('B2').click();
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Gras"]')!
        .click();
      expect(cell('B2').style.fontWeight).toBe('700');
      expect(map.get('format:B2:bold')).toBe('1');
      expect(map.get('B2')).toBe('=SOMME(B1;B1)');

      host.querySelector('summary')!.click();
      button('Nouveau graphique').click();
      const chartForm = host.querySelector<HTMLFormElement>(
        '.spreadsheet-chart-form'
      )!;
      const chartInputs = chartForm.querySelectorAll('input');
      chartInputs[0].value = 'Budget';
      chartInputs[1].value = 'A1:A2';
      chartInputs[2].value = 'B1:B2';
      chartForm.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(
        host.querySelector('svg[aria-label="Budget"]')?.textContent
      ).toContain('Fév · 8');
      map.set('B1', '6');
      expect(
        host.querySelector('svg[aria-label="Budget"]')?.textContent
      ).toContain('Fév · 12');

      button('Effacer le style').click();
      expect(cell('B2').style.fontWeight).toBe('');
      expect(map.get('B2')).toBe('=SOMME(B1;B1)');
    } finally {
      dispose();
      doc.destroy();
      host.remove();
    }
  });
  it('jumps to the last address and edits it without rendering the whole sheet', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Doc();
    const map = sheetMap({ doc: { yDoc: doc } });
    const dispose = mountSpreadsheet(host, map, false);
    try {
      const field = host.querySelector<HTMLInputElement>(
        'input[aria-label="Aller à une cellule"]'
      )!;
      field.focus();
      field.value = 'xfd1048576';
      field.form!.dispatchEvent(new Event('submit', { cancelable: true }));
      const last = host.querySelector<HTMLElement>(
        '[data-address="XFD1048576"]'
      );
      expect(last?.getAttribute('aria-selected')).toBe('true');
      expect(host.querySelector('[data-address="A1"]')).toBeNull();
      expect(host.querySelectorAll('td').length).toBeLessThan(400);
      expect(host.querySelector('table')?.getAttribute('aria-rowcount')).toBe(
        '1048577'
      );
      const formula = host.querySelector<HTMLInputElement>(
        'input[aria-label="Valeur ou formule"]'
      )!;
      formula.focus();
      formula.value = '75';
      formula.dispatchEvent(new Event('input'));
      formula.form!.dispatchEvent(new Event('submit', { cancelable: true }));
      expect(map.get('XFD1048576')).toBe('75');
      expect(last?.textContent).toBe('75');
    } finally {
      dispose();
      doc.destroy();
      host.remove();
    }
  });
  it('limits the number of cells when the parent temporarily expands to the scroll track', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const doc = new Doc();
    const height = vi
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockReturnValue(8_000_000);
    const width = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(1_800_000);
    let dispose: (() => void) | undefined;
    try {
      dispose = mountSpreadsheet(host, sheetMap({ doc: { yDoc: doc } }), false);
      expect(host.querySelectorAll('td').length).toBeLessThan(1600);
      expect(host.querySelector('[data-address="A1"]')).toBeTruthy();
    } finally {
      dispose?.();
      height.mockRestore();
      width.mockRestore();
      doc.destroy();
      host.remove();
    }
  });
});
