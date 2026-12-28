// @vitest-environment happy-dom
import { render } from 'lit';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderSchedule } from './gantt';
import type { ScheduleSource } from './gantt-data';

vi.mock('./labels', () => ({ label: (key: string) => key }));

const root = document.createElement('div');
document.body.append(root);
afterEach(() => {
  render(null, root);
});

function taskSource(
  rows: [string, string][],
  write = vi.fn(() => true)
): ScheduleSource {
  return {
    fields: [
      { id: 'id', name: 'ID' },
      { id: 'duration', name: 'Duration' },
    ],
    rows: rows.map(([id, duration]) => ({
      key: id,
      values: new Map([
        ['id', id],
        ['duration', duration],
      ]),
    })),
    canWrite: () => true,
    write,
  };
}
function durationField() {
  const field = root.querySelector<HTMLInputElement>(
    'input[aria-label="ganttDuration · A"]'
  );
  if (!field) throw new Error('Missing Gantt duration field');
  return field;
}

describe('Gantt reactive rendering', () => {
  it('keeps dirty values through a reactive edit on another row, then commits the original raw value', async () => {
    const write = vi.fn(() => true);
    render(
      renderSchedule(
        taskSource(
          [
            ['A', '2'],
            ['B', '3'],
          ],
          write
        ),
        'gantt',
        undefined,
        undefined,
        ''
      ),
      root
    );
    const input = durationField();
    input.focus();
    input.value = '6';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    render(
      renderSchedule(
        taskSource(
          [
            ['A', '2'],
            ['B', '4'],
          ],
          write
        ),
        'gantt',
        undefined,
        undefined,
        ''
      ),
      root
    );
    expect(durationField()).toBe(input);
    expect(input.value).toBe('6');
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
    expect(write).toHaveBeenCalledWith('A', 'duration', '2', '6', 'duration');
  });

  it('keeps a concurrent field edit visible but refuses to overwrite the new canonical value', async () => {
    const write = vi.fn(() => true);
    render(
      renderSchedule(
        taskSource([['A', '2']], write),
        'gantt',
        undefined,
        undefined,
        ''
      ),
      root
    );
    const input = durationField();
    input.focus();
    input.value = '6';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    render(
      renderSchedule(
        taskSource([['A', '8']], write),
        'gantt',
        undefined,
        undefined,
        ''
      ),
      root
    );
    expect(input.value).toBe('6');
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
    expect(write).not.toHaveBeenCalled();
    expect(input.value).toBe('8');
    expect(input.validationMessage).toBe('ganttConflict');
  });

  it('renders a fallback title as text, never an alias editor for the ID', () => {
    render(
      renderSchedule(
        taskSource([['A', '2']]),
        'gantt',
        { id: 'id', title: 'id', duration: 'duration' },
        undefined,
        ''
      ),
      root
    );
    expect(root.querySelector('input[aria-label="title · A"]')).toBeNull();
    expect(root.querySelector('.gt-row')?.textContent).toContain('A');
  });

  it('does not show a phantom Kanban card for task 501, and displays the truncation warning', () => {
    const source = taskSource(
      Array.from({ length: 501 }, (_, index) => ['row' + (index + 1), '1'])
    );
    render(
      renderSchedule(source, 'kanban', undefined, undefined, 'row501'),
      root
    );
    expect(root.querySelectorAll('.gt-card')).toHaveLength(0);
    expect(root.querySelectorAll('.gt-editor tbody tr')).toHaveLength(0);
    expect(root.textContent).toContain('ganttLimit');
    render(
      renderSchedule(source, 'kanban', undefined, undefined, 'row500'),
      root
    );
    expect(root.querySelectorAll('.gt-card')).toHaveLength(1);
    expect(root.querySelectorAll('.gt-editor tbody tr')).toHaveLength(1);
  });
});
