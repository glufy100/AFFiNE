import { describe, expect, it, vi } from 'vitest';

import { withPage } from './access';
import { rangeCycles } from './audit-rules';
import { type Access, executeTool } from './documents';
import { verifyRead } from './scope';

// Keep editor widgets out of the headless workspace permission tests.
vi.mock('./sheet-operations', () => ({}));
vi.mock('./charts', () => ({}));
vi.mock('./canvas', () => ({}));
vi.mock('./data', () => ({}));
const { fileTool } = vi.hoisted(() => ({ fileTool: vi.fn() }));
vi.mock('./files', () => ({ fileTool }));

function fixture() {
  const page = {
    id: 'note',
    title$: { value: 'Example' },
    waitForSyncReady: vi.fn(async () => {}),
    addPriorityLoad: () => vi.fn(),
    blockSuiteDoc: {
      id: 'note',
      readonly: false,
      root: { children: [] },
      addBlock: vi.fn(),
    },
  };
  const release = vi.fn();
  const ids = { value: ['note'] };
  const docs = {
    list: { nonTrashDocsIds$: ids },
    open: vi.fn(() => ({ doc: page, release })),
    createDoc: vi.fn(),
  };
  const guard = {
    can: vi.fn(
      async (permission: string, _id?: string) => permission === 'Doc_Read'
    ),
    can$: vi.fn((_permission: string, _id?: string) => ({ value: true })),
  };
  const check = vi.fn();
  const access = { docs, guard, check } as unknown as Access;
  return { access, page, docs, ids, guard, release, check };
}

describe('local MCP workspace permissions', () => {
  it('never opens unreadable pages during a workspace search or audit', async () => {
    const { access, docs, guard } = fixture();
    guard.can.mockResolvedValue(false);
    await expect(
      executeTool(access, { name: 'doc_search', args: { query: 'hidden' } })
    ).resolves.toMatchObject({ results: [] });
    await expect(
      executeTool(access, {
        name: 'audit_document',
        args: { scope: 'workspace' },
      })
    ).resolves.toMatchObject({ scanned: 0, findings: [] });
    await expect(
      executeTool(access, { name: 'audit_document', args: {} })
    ).rejects.toMatchObject({ code: 'INVALID_SCOPE' });
    expect(docs.open).not.toHaveBeenCalled();
  });

  it('only flags overlapping linked ranges in a dependency cycle', () => {
    const first = {
      docId: 'a',
      range: 'A1:A2',
      sourceDocId: 'b',
      sourceRange: 'B1:B2',
    };
    const other = {
      docId: 'b',
      range: 'B2',
      sourceDocId: 'a',
      sourceRange: 'C2',
    };
    expect(rangeCycles([first, other])).toEqual([]);
    const loop = { ...other, sourceRange: 'A2' };
    expect(rangeCycles([first, loop])).toEqual([first, loop]);
  });

  it('does not open a trashed, inaccessible or foreign note', async () => {
    const { access, docs, ids, guard } = fixture();
    const read = (docId: string) =>
      executeTool(access, { name: 'read_document', args: { docId } });
    await expect(read('foreign')).rejects.toThrow('unavailable');
    guard.can.mockResolvedValue(false);
    await expect(read('note')).rejects.toThrow('unavailable');
    ids.value = [];
    await expect(read('note')).rejects.toThrow('unavailable');
    expect(docs.open).not.toHaveBeenCalled();
  });

  it.each(['permission', 'trash'])(
    'rejects attachment data after %s changes during an asynchronous read',
    async revoked => {
      const { access, ids, guard, release } = fixture();
      fileTool.mockImplementationOnce(async () => {
        if (revoked === 'permission') guard.can.mockResolvedValue(false);
        else ids.value = [];
        return { text: 'synthetic attachment' };
      });
      await expect(
        executeTool(access, {
          name: 'read_attachment',
          args: { docId: 'note', blockId: 'file' },
        })
      ).rejects.toMatchObject({ code: 'DOCUMENT_UNAVAILABLE' });
      expect(release).toHaveBeenCalledOnce();
    }
  );

  it('returns an attachment when read access remains valid', async () => {
    const { access, release } = fixture();
    fileTool.mockResolvedValueOnce({ text: 'synthetic attachment' });
    await expect(
      executeTool(access, {
        name: 'read_attachment',
        args: { docId: 'note', blockId: 'file' },
      })
    ).resolves.toMatchObject({ text: 'synthetic attachment' });
    expect(release).toHaveBeenCalledOnce();
  });

  it('rechecks projected source rights after the final target permission await and isolates requests', async () => {
    const { access, ids, guard } = fixture();
    ids.value.push('source');
    guard.can$.mockImplementation((_, id) => ({ value: id !== 'source' }));
    fileTool.mockImplementationOnce((requestAccess: Access) => {
      requestAccess.readSources?.add('source');
      return { text: 'synthetic linked data' };
    });
    const read = () =>
      executeTool(access, {
        name: 'read_attachment',
        args: { docId: 'note', blockId: 'file' },
      });
    await expect(read()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    fileTool.mockResolvedValueOnce({ text: 'independent attachment' });
    await expect(read()).resolves.toMatchObject({
      text: 'independent attachment',
    });
  });

  it.each(['Doc_Read', 'Doc_Update'])(
    'denies a write when %s is revoked during permission loading',
    async revoked => {
      const { access, guard, release } = fixture();
      let changed = false;
      guard.can.mockImplementation(async permission => {
        if (permission === 'Doc_Update') changed = true;
        return true;
      });
      guard.can$.mockImplementation(permission => ({
        value: !(changed && permission === revoked),
      }));
      const write = vi.fn();
      await expect(withPage(access, 'note', write, true)).rejects.toThrow();
      expect(write).not.toHaveBeenCalled();
      expect(release).toHaveBeenCalledOnce();
    }
  );

  it('rechecks all earlier titles after the final permission check', async () => {
    const { access, guard, ids } = fixture();
    ids.value.push('later');
    let changed = false;
    guard.can.mockImplementation(async (_, id) => {
      if (id === 'later') changed = true;
      return true;
    });
    guard.can$.mockImplementation((_, id) => ({
      value: !(changed && id === 'note'),
    }));
    await expect(verifyRead(access, ['note', 'later'])).rejects.toMatchObject({
      code: 'DOCUMENT_UNAVAILABLE',
    });
  });

  it('requires read access to a page before inserting a mention', async () => {
    const { access, docs, ids, guard } = fixture();
    ids.value.push('private');
    guard.can.mockImplementation(async (_, id) => id === 'note');
    await expect(
      executeTool(access, {
        name: 'insert_page_mention',
        args: {
          docId: 'note',
          blockId: 'paragraph',
          targetDocId: 'private',
          expectedText: 'Hello',
        },
      })
    ).rejects.toThrow('unavailable');
    expect(docs.open).not.toHaveBeenCalled();
  });

  it('refuses note batch previews on read-only pages and locked or database ancestors', async () => {
    const { access, page, guard } = fixture();
    const batch = () =>
      executeTool(access, {
        name: 'batch_blocks',
        args: {
          docId: 'note',
          operations: [
            { blockId: 'line', expectedText: 'Before', text: 'After' },
          ],
        },
      });
    await expect(batch()).rejects.toMatchObject({ code: 'DOCUMENT_READ_ONLY' });
    guard.can.mockResolvedValue(true);
    const parent = {
      id: 'parent',
      flavour: 'affine:note',
      props: { lockedBySelf: true },
    };
    Object.assign(page.blockSuiteDoc, {
      getModelById: () => ({
        id: 'line',
        props: {},
        flavour: 'affine:paragraph',
        parent,
      }),
    });
    await expect(batch()).rejects.toMatchObject({
      code: 'BLOCK_LOCKED',
      details: { field: 'operations.0' },
    });
    parent.flavour = 'affine:database';
    parent.props.lockedBySelf = false;
    await expect(batch()).rejects.toThrow('outside a database');
  });

  it('checks create and update rights separately, even in a writable session', async () => {
    const { access, page, docs, guard, release } = fixture();
    await expect(
      executeTool(access, {
        name: 'create_document',
        args: { title: 'Title', text: 'hello' },
      })
    ).rejects.toThrow('Cannot create');
    await expect(
      executeTool(access, {
        name: 'append_to_document',
        args: { docId: 'note', text: 'hello' },
      })
    ).rejects.toThrow('read-only');
    expect(guard.can).toHaveBeenCalledWith('Doc_Update', 'note');
    expect(guard.can).toHaveBeenCalledWith('Workspace_CreateDoc');
    expect(docs.createDoc).not.toHaveBeenCalled();
    expect(page.blockSuiteDoc.addBlock).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });

  it('drops a pending write if the session is revoked during loading', async () => {
    const { access, page, guard, check, release } = fixture();
    guard.can.mockResolvedValue(true);
    page.waitForSyncReady.mockImplementationOnce(async () => {
      check.mockImplementation((write: boolean) => {
        if (write) throw new Error('revoked');
      });
    });
    await expect(
      executeTool(access, {
        name: 'append_to_document',
        args: { docId: 'note', text: 'hello' },
      })
    ).rejects.toThrow('revoked');
    expect(page.blockSuiteDoc.addBlock).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledOnce();
  });
});
