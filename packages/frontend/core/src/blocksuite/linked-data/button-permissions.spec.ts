import { describe, expect, it, vi } from 'vitest';

import type { Action } from './actions';
import {
  authorizeButtonActions,
  hasLiveButtonPermissions,
} from './button-permissions';
import type { SourceServices } from './source';

const page: Action = {
  kind: 'pageAction',
  title: 'Synthetic',
  body: 'Synthetic',
};
const insert: Action = { kind: 'insertAction', body: 'Synthetic' };

function fixture() {
  const permissions: Record<string, boolean> = {
    Doc_Read: true,
    Doc_Update: true,
    Workspace_CreateDoc: true,
  };
  const ids = { value: ['note'] };
  const guard = {
    can: vi.fn(async (permission: string) => permissions[permission]),
    can$: (permission: string) => ({ value: permissions[permission] }),
  };
  const services = {
    docs: { list: { nonTrashDocsIds$: ids } },
    guard,
  } as unknown as SourceServices;
  return { permissions, guard, services, ids };
}

describe('action button permissions', () => {
  it.each(['Doc_Read', 'Doc_Update', 'Workspace_CreateDoc'])(
    'denies %s revoked while approval is pending',
    async permission => {
      const { permissions, guard, services } = fixture();
      const gate = Promise.withResolvers<boolean>();
      guard.can.mockImplementation(async check =>
        check === 'Workspace_CreateDoc' ? gate.promise : true
      );
      const result = authorizeButtonActions(services, 'note', [page]);
      permissions[permission] = false;
      gate.resolve(true);
      await expect(result).resolves.toBe(false);
    }
  );

  it('does not require page creation rights for editing in the same note', async () => {
    const { permissions, guard, services } = fixture();
    permissions.Workspace_CreateDoc = false;
    await expect(
      authorizeButtonActions(services, 'note', [insert])
    ).resolves.toBe(true);
    expect(guard.can).not.toHaveBeenCalledWith('Workspace_CreateDoc');
    await expect(
      authorizeButtonActions(services, 'note', [page])
    ).resolves.toBe(false);
  });

  it('denies a document trashed before execution', async () => {
    const { services, ids } = fixture();
    await expect(
      authorizeButtonActions(services, 'note', [page])
    ).resolves.toBe(true);
    ids.value = [];
    expect(hasLiveButtonPermissions(services, 'note', true)).toBe(false);
  });
});
