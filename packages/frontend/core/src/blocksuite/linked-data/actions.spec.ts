import { describe, expect, it } from 'vitest';

import {
  type Action,
  buttonSchema,
  expand,
  hasNewRow,
  maxActions,
  resolveActions,
  templateLines,
} from './actions';

const variables = {
  page: 'Sprint {{time}}',
  date: '2026-03-05',
  time: '09:15',
};
const page: Action = {
  kind: 'pageAction',
  title: 'Review · {{page}}',
  body: '{{date}} at {{time}}',
};
const config = { name: 'Meeting', color: 'blue', actions: [page] } as const;

describe('button actions', () => {
  it('expands only the supported variables, exactly once', () => {
    expect(expand('{{page}} / {{unknown}}', variables)).toBe(
      'Sprint {{time}} / {{unknown}}'
    );
    const result = resolveActions(buttonSchema.parse(config), variables);
    expect(result).toEqual([
      {
        kind: 'pageAction',
        title: 'Review · Sprint {{time}}',
        body: '2026-03-05 at 09:15',
      },
    ]);
    expect(page.title).toContain('{{page}}');
  });
  it('turns headings and tasks into blocks, retaining blank lines and literal text', () => {
    expect(templateLines('## Plan\r\n\r\n- [ ] Call\n<script>')).toEqual([
      { type: 'h2', text: 'Plan' },
      { type: 'text', text: '' },
      { type: 'todo', text: 'Call' },
      { type: 'text', text: '<script>' },
    ]);
  });
  it('rejects unknown actions, missing targets and oversized batches', () => {
    for (const actions of [
      [],
      [{ kind: 'unknown' }],
      [{ kind: 'rowAction', database: '', title: 'Task' }],
      Array.from({ length: maxActions + 1 }, () => page),
      [{ kind: 'insertAction', body: 'x\n'.repeat(101) }],
    ]) {
      expect(buttonSchema.safeParse({ ...config, actions }).success).toBe(
        false
      );
    }
    expect(() =>
      resolveActions(buttonSchema.parse(config), {
        ...variables,
        page: 'a'.repeat(300),
      })
    ).toThrow();
  });
  it('requires an earlier add action on the same database', () => {
    const actions: Action[] = [
      page,
      { kind: 'rowAction', database: 'A', title: 'New' },
    ];
    expect(hasNewRow(actions, 1, 'A')).toBe(false);
    expect(hasNewRow(actions, 2, 'B')).toBe(false);
    expect(hasNewRow(actions, 2, 'A')).toBe(true);
  });
});
