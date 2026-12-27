import type { Store } from '@blocksuite/affine/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import { SessionLog } from './session';

afterEach(() => vi.useRealTimers());

describe('local MCP activity', () => {
  it('never rolls back a later user or sync edit', () => {
    const history = new SessionLog();
    const doc = new Doc();
    const blocks = doc.getMap('blocks');
    const page = {
      spaceDoc: doc,
      id: 'page',
      doc: { yBlocks: blocks },
    } as unknown as Store;
    const release = vi.fn();
    const write = () =>
      history.capture(
        page,
        {
          name: 'append_to_document',
          args: { docId: 'page', text: 'Sensitive content' },
        },
        () => release,
        () => blocks.set('line', 'new')
      );
    write();
    const id = history.entries[0].changeId;
    expect(JSON.stringify(history.entries)).not.toContain('Sensitive content');
    expect(history.entries[0].undoable).toBe(true);
    blocks.set('line', 'subsequent change');
    expect(() => history.undo(page, id)).toThrow('expired');
    expect(blocks.get('line')).toBe('subsequent change');
    expect(release).toHaveBeenCalledOnce();
    write();
    history.undo(page, history.entries[0].changeId);
    expect(blocks.get('line')).toBe('subsequent change');
    history.close();
    expect(release).toHaveBeenCalledTimes(2);
    doc.destroy();
  });
  it('rolls back a note batch on a synchronous failure without recording a change', () => {
    const history = new SessionLog();
    const doc = new Doc();
    const blocks = doc.getMap('blocks');
    const page = {
      id: 'note',
      spaceDoc: doc,
      doc: { yBlocks: blocks },
    } as unknown as Store;
    blocks.set('line', 'Before');
    const retain = vi.fn(() => vi.fn());
    expect(() =>
      history.capture(
        page,
        {
          name: 'batch_blocks',
          args: {
            docId: 'note',
            operations: [
              { blockId: 'line', expectedText: 'Before', text: 'After' },
            ],
          },
        },
        retain,
        () => {
          doc.transact(() => {
            blocks.set('line', 'After');
            throw new Error('injected failure');
          }, doc.clientID);
        }
      )
    ).toThrow('injected failure');
    expect(blocks.get('line')).toBe('Before');
    expect(history.entries).toHaveLength(0);
    expect(retain).not.toHaveBeenCalled();
    history.close();
    doc.destroy();
  });

  it('runs only the scheduled count and cancels pending runs on revocation', async () => {
    vi.useFakeTimers();
    const history = new SessionLog();
    const run = vi.fn(async () => {});
    const args = {
      docId: 'page',
      blockId: 'button',
      expectedName: 'Checklist',
      minutes: 1,
      runs: 2,
    };
    history.schedule(args, run);
    await vi.advanceTimersByTimeAsync(59999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120001);
    expect(run).toHaveBeenCalledTimes(2);
    expect(history.schedules()).toHaveLength(0);
    history.schedule(args, run);
    history.reset();
    await vi.advanceTimersByTimeAsync(60000);
    expect(run).toHaveBeenCalledTimes(2);
    history.close();
  });
});
