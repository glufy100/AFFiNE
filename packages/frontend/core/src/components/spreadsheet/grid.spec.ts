// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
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
    expect(host.querySelector<HTMLInputElement>('input')?.readOnly).toBe(true);
    cleanup();
    host.remove();
  });
});
