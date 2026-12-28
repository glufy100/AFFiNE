import { describe, expect, it, vi } from 'vitest';

import {
  commitScheduleInput,
  markScheduleInput,
  syncScheduleInput,
} from './gantt-input';

describe('schedule drafts', () => {
  it('keeps edits when another row triggers a reactive render, and commits original raw before', async () => {
    const input = { value: '' };
    syncScheduleInput(input, 'source-A/row-1/progress', '50%', '50');
    input.value = '65';
    markScheduleInput(input);
    syncScheduleInput(input, 'source-A/row-1/progress', '50%', '50');
    expect(input.value).toBe('65');
    const write = vi.fn(() => true);
    const conflict = vi.fn();
    expect(
      await commitScheduleInput(
        input,
        'source-A/row-1/progress',
        true,
        write,
        conflict
      )
    ).toBe(true);
    expect(write).toHaveBeenCalledWith('50%', '65');
    expect(conflict).not.toHaveBeenCalled();
    syncScheduleInput(input, 'source-A/row-1/progress', '65', '65');
    expect(input.value).toBe('65');
  });

  it('refuses to overwrite a newer source value even if the user draft stayed visible', async () => {
    const input = { value: '' };
    syncScheduleInput(input, 'A', 'before', 'before');
    input.value = 'draft';
    markScheduleInput(input);
    syncScheduleInput(input, 'A', 'other editor', 'other editor');
    expect(input.value).toBe('draft');
    const write = vi.fn(() => true);
    const conflict = vi.fn();
    expect(await commitScheduleInput(input, 'A', true, write, conflict)).toBe(
      false
    );
    expect(write).not.toHaveBeenCalled();
    expect(conflict).toHaveBeenCalledOnce();
    expect(input.value).toBe('other editor');
  });

  it('resets drafts on source identity change and ignores stale async completions', async () => {
    const input = { value: '' };
    syncScheduleInput(input, 'A', 'before', 'before');
    input.value = 'draft';
    markScheduleInput(input);
    const deferred = Promise.withResolvers<boolean>();
    const pending = commitScheduleInput(
      input,
      'A',
      true,
      () => deferred.promise,
      vi.fn()
    );
    syncScheduleInput(input, 'B', 'new source', 'new source');
    deferred.resolve(false);
    await pending;
    expect(input.value).toBe('new source');
  });
});
