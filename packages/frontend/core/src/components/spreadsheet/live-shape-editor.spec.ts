// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { openLiveShapeLabelEditor } from './live-shape-editor';
import { publish, registerCellWriter } from './live-values';
import type { SheetMap } from './model';

function fixture() {
  const doc = new Doc();
  const map: SheetMap = doc.getMap('sheet');
  let editable = true;
  let current = true;
  let owner: string | undefined;
  const value = '192.0.2.10';
  const write = vi.fn(async () => true);
  const off = registerCellWriter(map, {
    canWrite: (_cell, _doc, view) => editable && (!owner || owner === view),
    authority: (_cell, view) => ({ selected: owner === view, editable }),
    setAuthority: async (_cell, view) => {
      if (!editable) return false;
      owner = owner === view ? undefined : view;
      update();
      return true;
    },
    write,
  });
  function update() {
    publish(map, {
      cells: new Map(),
      sources: new Map([['source', () => value]]),
      issues: [],
    });
  }
  update();
  return {
    write,
    open: () =>
      openLiveShapeLabelEditor(map, 'source', 'B3', () => current, 'shape:one'),
    setOwner(view: string) {
      owner = view;
      update();
    },
    revoke() {
      editable = false;
      update();
    },
    detach() {
      current = false;
      update();
    },
    dispose() {
      document.querySelector('dialog')?.close();
      off();
      doc.destroy();
    },
  };
}
afterEach(() => {
  document.body.replaceChildren();
});

it('edits the original cell instead of storing a fallback on the shape', async () => {
  const f = fixture();
  try {
    f.open();
    const dialog = document.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    const input = dialog.querySelector('input')!;
    expect(input.value).toBe('192.0.2.10');
    input.value = '192.0.2.11';
    dialog
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(f.write).toHaveBeenCalledTimes(1));
    expect(f.write).toHaveBeenCalledWith(
      'B3',
      '192.0.2.11',
      '192.0.2.10',
      'source',
      expect.any(Function),
      'shape:one'
    );
    await vi.waitFor(() => expect(dialog.open).toBe(false));
  } finally {
    f.dispose();
  }
});
it.each(['revoke', 'detach'] as const)(
  'closes a dialog and clears the old source value on %s',
  action => {
    const f = fixture();
    try {
      f.open();
      const dialog = document.querySelector('dialog')!;
      const input = dialog.querySelector('input')!;
      expect(input.value).toBe('192.0.2.10');
      f[action]();
      expect(dialog.open).toBe(false);
      expect(input.value).toBe('');
      expect(f.write).not.toHaveBeenCalled();
    } finally {
      f.dispose();
    }
  }
);

it('allows a deliberate transfer of exclusive authority to this shape', async () => {
  const f = fixture();
  try {
    f.setOwner('sheet');
    f.open();
    const dialog = document.querySelector('dialog')!;
    const input = dialog.querySelector(
      'input:not([type="checkbox"])'
    ) as HTMLInputElement;
    const checkbox = dialog.querySelector(
      'input[type="checkbox"]'
    ) as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(checkbox.checked).toBe(false);
    checkbox.click();
    await vi.waitFor(() => {
      expect(checkbox.checked).toBe(true);
      expect(input.disabled).toBe(false);
    });
  } finally {
    f.dispose();
  }
});
