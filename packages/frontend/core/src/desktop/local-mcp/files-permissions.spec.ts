// @vitest-environment happy-dom
import type { Store } from '@blocksuite/affine/store';
import { describe, expect, it, vi } from 'vitest';

import type { Access } from './access';
import { fileTool } from './files';

vi.mock('@affine/core/modules/pdf/renderer', () => ({ PDFRenderer: class {} }));

function fixture() {
  const permissions: Record<string, boolean> = {
    Doc_Read: true,
    Doc_Update: true,
    Workspace_Blobs_Upload: true,
  };
  const guard = {
    can: vi.fn(async (permission: string) => permissions[permission]),
    can$: (permission: string) => ({ value: permissions[permission] }),
  };
  const addBlock = vi.fn(() => 'attachment');
  const upload = Promise.withResolvers<string>();
  const set = vi.fn(() => upload.promise);
  const store = {
    id: 'note',
    readonly: false,
    root: { children: [{ id: 'paragraph-parent', flavour: 'affine:note' }] },
    blobSync: { set },
    addBlock,
  } as unknown as Store;
  const access = {
    check: vi.fn(),
    guard,
    docs: { list: { nonTrashDocsIds$: { value: ['note'] } } },
  } as unknown as Access;
  const attach = () =>
    fileTool(access, store, {
      name: 'attach_file',
      args: {
        docId: 'note',
        name: 'fixture.txt',
        mime: 'text/plain',
        data: 'c2FtcGxl',
      },
    });
  return { permissions, guard, addBlock, set, upload, attach };
}

describe('attachment write permissions', () => {
  it.each(['Doc_Read', 'Doc_Update', 'Workspace_Blobs_Upload'])(
    'does not attach a file if %s is revoked during storage',
    async permission => {
      const { permissions, set, upload, addBlock, attach } = fixture();
      const result = attach();
      await vi.waitFor(() => expect(set).toHaveBeenCalledOnce());
      permissions[permission] = false;
      upload.resolve('fixture-blob');
      await expect(result).rejects.toThrow();
      expect(addBlock).not.toHaveBeenCalled();
    }
  );
  it('attaches a permitted file normally', async () => {
    const { upload, addBlock, attach } = fixture();
    upload.resolve('fixture-blob');
    await expect(attach()).resolves.toMatchObject({ blockId: 'attachment' });
    expect(addBlock).toHaveBeenCalledOnce();
  });
});
