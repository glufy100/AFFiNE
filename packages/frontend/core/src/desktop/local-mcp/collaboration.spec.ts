// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Access } from './access';
import { collaborate } from './collaboration';

vi.mock('@affine/core/modules/share-doc', () => ({
  ShareInfoService: class {},
}));
vi.mock('@affine/graphql', () => ({
  PublicDocMode: { Page: 'Page', Edgeless: 'Edgeless' },
}));
vi.mock('@blocksuite/affine/store', () => ({ Text: class {} }));

function fixture() {
  const share = {
    isShared$: { value: false },
    sharedMode$: { value: null },
    error$: { value: null },
    waitForRevalidation: vi.fn(),
    enableShare: vi.fn(),
    disableShare: vi.fn(),
  };
  const doc = {
    title$: { value: 'Page' },
    blockSuiteDoc: {},
    scope: { get: () => ({ shareInfo: share }) },
    waitForSyncReady: vi.fn(),
    addPriorityLoad: () => vi.fn(),
  };
  const snapshot = {
    blocks: { props: { text: { delta: [{ insert: 'Hello' }] } }, children: [] },
  };
  const entity = {
    fetchCommentPage: vi.fn(async (after?: string) =>
      after
        ? {
            comments: [{ id: 'later', content: { snapshot } }],
            hasNextPage: false,
          }
        : {
            comments: [{ id: 'first', content: { snapshot } }],
            hasNextPage: true,
            endCursor: 'next',
          }
    ),
    resolveComment: vi.fn(),
    postSnapshot: vi.fn(async () => 'posted'),
  };
  const temp = {
    getModelsByFlavour: () => [{}],
    updateBlock: vi.fn(),
    dispose: vi.fn(),
  };
  const guard = vi.fn(async () => true);
  const access = {
    docs: {
      list: { nonTrashDocsIds$: { value: ['p'] } },
      open: () => ({ doc, release: vi.fn() }),
    },
    services: {
      synced: true,
      comments: { get: () => ({ obj: entity, release: vi.fn() }) },
      snapshots: { createStore: () => temp, getSnapshot: () => snapshot },
    },
    guard: { can: guard },
    check: vi.fn(),
  } as unknown as Access;
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  return { access, entity, share, confirm, guard, temp };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('synced workspace tools', () => {
  it('requires explicit in-app confirmation before sending a comment or publishing', async () => {
    const { access, entity, share, confirm, temp } = fixture();
    const add = () =>
      collaborate(access, {
        name: 'add_comment',
        args: { docId: 'p', text: 'Reply' },
      });
    const publish = () =>
      collaborate(access, {
        name: 'set_sharing',
        args: { docId: 'p', expectedTitle: 'Page', enabled: true },
      });
    await expect(add()).rejects.toThrow('Confirm');
    await expect(publish()).rejects.toThrow('Confirm');
    expect(entity.postSnapshot).not.toHaveBeenCalled();
    expect(temp.dispose).toHaveBeenCalledOnce();
    expect(share.enableShare).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await expect(add()).resolves.toEqual({ commentId: 'posted' });
    await publish();
    expect(share.enableShare).toHaveBeenCalledWith('Page');
    await collaborate(access, { name: 'get_sharing', args: { docId: 'p' } });
    expect(share.waitForRevalidation).toHaveBeenCalledOnce();
  });
  it('checks thread membership and honors revocations before showing a prompt', async () => {
    const { access, entity, guard, confirm } = fixture();
    const resolve = (commentId: string) =>
      collaborate(access, {
        name: 'resolve_comment',
        args: { docId: 'p', commentId, resolved: true },
      });
    await expect(
      collaborate(access, { name: 'list_comments', args: { docId: 'p' } })
    ).resolves.toMatchObject({
      next: 'next',
      comments: [{ id: 'first', text: 'Hello' }],
    });
    await expect(resolve('foreign')).rejects.toThrow('unavailable');
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await resolve('later');
    expect(entity.resolveComment).toHaveBeenCalledWith('later', true);
    guard.mockResolvedValue(false);
    await expect(resolve('later')).rejects.toThrow();
    expect(entity.resolveComment).toHaveBeenCalledOnce();
  });
});
