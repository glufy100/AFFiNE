import { describe, expect, it } from 'vitest';

import {
  calculateSchedule,
  displayedScheduleTasks,
  formatDay,
  inferScheduleFields,
  maxTasks,
  parseDay,
  readTasks,
  resolveScheduleFields,
  safeTaskProgress,
  scheduleNumber,
  type Task,
} from './gantt-data';
const day = (s: string) => parseDay(s)!;
const task = (
  id: string,
  duration: number,
  dependencies: string[] = [],
  start?: string
): Task => ({
  id,
  key: id,
  title: id,
  duration,
  dependencies,
  progress: 0,
  start: start ? day(start) : undefined,
  status: '',
  invalid: false,
});
describe('dynamic schedule', () => {
  it('computes dependency chain, parallel slack, milestones and deadlines', () => {
    const s = calculateSchedule(
      [
        task('a', 3, [], '2026-03-28'),
        task('b', 2, ['a']),
        task('c', 1, ['a']),
        { ...task('d', 0, ['b', 'c']), deadline: day('2026-04-01') },
      ],
      day('2026-03-28')
    );
    expect(formatDay(s.finish)).toBe('2026-04-02');
    expect(s.tasks.map(t => t.critical)).toEqual([true, true, false, true]);
    expect(s.tasks[2].slack).toBe(1);
    expect(s.tasks[3].delayed).toBe(1);
  });
  it('reports missing, duplicate, cycles and dependent failures instead of fake dates', () => {
    const s = calculateSchedule(
      [
        task('a', 1, ['b']),
        task('b', 1, ['a']),
        task('c', 1, ['a']),
        task('d', 1, ['unknown']),
        task('e', 1),
        { ...task('e', 1), key: 'e2' },
        task('valid', 2),
      ],
      day('2026-12-28')
    );
    expect(s.tasks.map(t => t.id)).toEqual(['valid']);
    expect(s.issues.map(i => i.kind)).toEqual(
      expect.arrayContaining(['cycle', 'blocked', 'duplicate', 'missing'])
    );
  });
  it('uses calendar days and weighted progress', () => {
    expect(parseDay('2026-02-30')).toBeUndefined();
    const s = calculateSchedule(
      [{ ...task('a', 3, [], '2026-03-28'), progress: 100 }, task('b', 1)],
      day('2026-03-28')
    );
    expect(s.progress).toBe(75);
    expect(formatDay(s.finish)).toBe('2026-03-31');
  });
  it('excludes invalid dependencies from the shared date origin', () => {
    const s = calculateSchedule(
      [
        task('A', 1),
        task('B', 1, ['missing'], '2020-01-01'),
        task('C', 1, ['C'], '2019-01-01'),
      ],
      day('2026-01-01')
    );
    expect(formatDay(s.start)).toBe('2026-01-01');
    expect(s.tasks.map(t => [t.id, t.delayed])).toEqual([['A', 0]]);
  });
  it('normalizes percentage progress and refuses nonfinite or invalid progress', () => {
    expect(scheduleNumber('50%', true)).toBe(50);
    expect(scheduleNumber('12,5%', true)).toBe(12.5);
    expect(scheduleNumber('3%')).toBeUndefined();
    expect(scheduleNumber('abc', true)).toBeUndefined();
    expect(safeTaskProgress(NaN)).toBeUndefined();
    expect(safeTaskProgress(101)).toBeUndefined();
    expect(safeTaskProgress(50)).toBe(50);
    const tasks = readTasks(
      {
        fields: [],
        rows: [
          {
            key: 'A',
            values: new Map([
              ['d', '3'],
              ['p', '50%'],
            ]),
          },
          {
            key: 'B',
            values: new Map([
              ['d', '3'],
              ['p', 'abc'],
            ]),
          },
        ],
      },
      { duration: 'd', progress: 'p' }
    );
    expect(tasks[0].progress).toBe(50);
    expect(tasks[1].invalid).toBe(true);
  });
  it('never maps an ID or duration as the default editable title', () => {
    const source = {
      fields: [
        { id: 'a', name: 'ID' },
        { id: 'b', name: 'Duration' },
      ],
      rows: [
        {
          key: 'r',
          values: new Map([
            ['a', 'A'],
            ['b', '1'],
          ]),
        },
      ],
    };
    expect(inferScheduleFields(source)).toEqual({
      id: 'a',
      title: undefined,
      duration: 'b',
    });
    const resolved = resolveScheduleFields(source, {
      id: 'a',
      title: 'a',
      duration: 'b',
    });
    expect(resolved.title).toBeUndefined();
    expect(readTasks(source, resolved)[0]).toMatchObject({
      id: 'A',
      title: 'A',
    });
    const separate = {
      ...source,
      fields: [...source.fields, { id: 'c', name: 'Label' }],
    };
    expect(resolveScheduleFields(separate).title).toBe('c');
  });
  it('bounds all rendered and calculated tasks to the same 500 records', () => {
    const input = Array.from({ length: maxTasks + 1 }, (_, i) =>
      task(String(i), 1)
    );
    const result = calculateSchedule(input, day('2026-01-01'));
    expect(displayedScheduleTasks(input)).toHaveLength(maxTasks);
    expect(displayedScheduleTasks(input).at(-1)?.key).toBe(
      String(maxTasks - 1)
    );
    expect(result.tasks).toHaveLength(maxTasks);
    expect(result.issues).toContainEqual({ key: '', kind: 'limit' });
  });
  it('rejects date overflow rather than truncating an expanded year, including predecessor overflow', () => {
    expect(parseDay('0000-12-31')).toBeUndefined();
    expect(parseDay('10000-01-01')).toBeUndefined();
    const max = day('9999-12-31');
    expect(formatDay(max)).toBe('9999-12-31');
    expect(formatDay(max + 1)).toBe('—');
    const result = calculateSchedule(
      [
        task('A', 1, [], '9999-12-30'),
        task('B', 1, ['A']),
        task('C', 0, ['B']),
        task('D', 1, [], '9999-12-31'),
      ],
      day('2026-01-01')
    );
    expect(result.tasks.map(t => t.id)).toEqual(['A']);
    expect(formatDay(result.finish)).toBe('9999-12-31');
    expect(result.issues).toEqual(
      expect.arrayContaining([
        { key: 'B', kind: 'range' },
        { key: 'C', kind: 'blocked' },
        { key: 'D', kind: 'range' },
      ])
    );
  });
});
