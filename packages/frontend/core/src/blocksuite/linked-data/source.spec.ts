import { BehaviorSubject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import {
  type Access,
  authorizeSourceEdit,
  observeSource,
  type SourceServices,
} from './source';

function fixture() {
  const read = new BehaviorSubject<boolean | undefined>(undefined);
  const write = new BehaviorSubject<boolean | undefined>(undefined);
  const trash = new BehaviorSubject(false);
  const ready = Promise.withResolvers<void>();
  const release = vi.fn();
  const stop = vi.fn();
  const open = vi.fn(() => ({
    doc: {
      blockSuiteDoc: { id: 'original' },
      addPriorityLoad: () => stop,
      waitForSyncReady: () => ready.promise,
    },
    release,
  }));
  const services = {
    guard: {
      can$: (action: string) => (action === 'Doc_Read' ? read : write),
      revalidateCan: vi.fn(),
    },
    docs: {
      list: { doc$: () => of({ trash$: trash, title$: of('Source') }) },
      open,
    },
  } as unknown as SourceServices;
  const states: Access[] = [];
  const sub = observeSource(services, 'original').subscribe(value =>
    states.push(value)
  );
  return { read, write, trash, ready, open, stop, release, sub, states };
}

describe('linked block access', () => {
  it('does not open a source before the reader has permission', () => {
    const { read, open, states, sub } = fixture();
    expect(states.at(-1)?.status).toBe('loading');
    read.next(false);
    expect(states.at(-1)).toEqual({ status: 'unavailable' });
    expect(open).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('discards delayed content and releases the pooled document when access is revoked', async () => {
    const { read, ready, sub, states, release, stop } = fixture();
    read.next(true);
    read.next(false);
    ready.resolve();
    await ready.promise;
    expect(states.some(s => s.status === 'ready')).toBe(false);
    expect(release).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
    sub.unsubscribe();
  });

  it('rechecks write permission, trash and restoration without reopening on every edit', async () => {
    const { read, write, trash, ready, open, sub, states, release } = fixture();
    read.next(true);
    ready.resolve();
    await ready.promise;
    expect(states.at(-1)).toMatchObject({ status: 'ready', editable: false });
    write.next(true);
    expect(states.at(-1)).toMatchObject({ status: 'ready', editable: true });
    write.next(false);
    expect(states.at(-1)).toMatchObject({ status: 'ready', editable: false });
    expect(open).toHaveBeenCalledOnce();
    trash.next(true);
    expect(states.at(-1)).toEqual({ status: 'unavailable' });
    expect(release).toHaveBeenCalledOnce();
    trash.next(false);
    await ready.promise;
    expect(states.at(-1)?.status).toBe('ready');
    sub.unsubscribe();
    expect(release).toHaveBeenCalledTimes(2);
  });
});

describe('linked write authorization', () => {
  it('rejects revoked access or changed view during a pending permission reload', async () => {
    const permissions = new BehaviorSubject(true);
    const visible = new BehaviorSubject(['source', 'destination']);
    const pending = Promise.withResolvers<boolean>();
    let current = true;
    const services = {
      docs: { list: { nonTrashDocsIds$: visible } },
      guard: {
        can: () => pending.promise,
        can$: () => permissions,
      },
    } as unknown as SourceServices;
    const write = authorizeSourceEdit(
      services,
      ['source', 'destination'],
      () => current
    );
    permissions.next(false);
    pending.resolve(true);
    expect(await write).toBe(false);
    permissions.next(true);
    const stale = authorizeSourceEdit(
      services,
      ['source', 'destination'],
      () => current
    );
    current = false;
    expect(await stale).toBe(false);
    current = true;
    expect(
      await authorizeSourceEdit(
        services,
        ['source', 'destination'],
        () => current
      )
    ).toBe(true);
    visible.next(['destination']);
    expect(
      await authorizeSourceEdit(
        services,
        ['source', 'destination'],
        () => current
      )
    ).toBe(false);
  });
});
