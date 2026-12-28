import { publish } from '@affine/core/components/spreadsheet/live-values';
import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { GroupElementModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { describe, expect, it, vi } from 'vitest';
import { Doc } from 'yjs';

import type { Access } from './access';
import type * as Scope from './scope';
import { searchDocuments } from './search';

const { candidate, read, verify } = vi.hoisted(() => ({
  candidate: vi.fn(),
  read: vi.fn(),
  verify: vi.fn(),
}));

vi.mock('./scope', async importOriginal => {
  const actual = await importOriginal<typeof Scope>();
  return {
    ...actual,
    candidates: candidate,
    location: (_: Access, docId: string) => ({ docId }),
    readWithLinks: read,
    verifyRead: verify,
  };
});

describe('workspace search linked source permissions', () => {
  it('rechecks the projected source after scanning other pages', async () => {
    const { spaceDoc, other } = { spaceDoc: new Doc(), other: new Doc() };
    const map = spreadsheetMap(spaceDoc);
    map.set('A1', '');
    publish(map, {
      cells: new Map([['A1', 'secret']]),
      sources: new Map([['source', () => 'secret']]),
      issues: [],
    });
    candidate.mockResolvedValue(['dest', 'other']);
    let revoked = false;
    const stores = new Map([
      ['dest', { id: 'dest', spaceDoc }],
      ['other', { id: 'other', spaceDoc: other }],
    ]);
    read.mockImplementation(async (_, id, run) => {
      if (id === 'other') revoked = true;
      return run(stores.get(id) as unknown as Store, id);
    });
    verify.mockImplementation(async (_, ids: string[]) => {
      if (revoked && ids.includes('source')) throw new Error('source revoked');
    });
    const access = {
      check: () => {},
      docs: {
        list: { doc$: () => ({ value: undefined }) },
      },
    } as unknown as Access;
    try {
      await expect(
        searchDocuments(access, { query: 'secret', types: ['cell'] })
      ).rejects.toThrow('source revoked');
      expect(verify).toHaveBeenCalledWith(access, ['dest', 'source']);
    } finally {
      publish(map, undefined);
      spaceDoc.destroy();
      other.destroy();
    }
  });
});

it('uses the authorized projections path for a connector-only search and rechecks the source before reply', async () => {
  const spaceDoc = new Doc();
  const map = spreadsheetMap(spaceDoc);
  publish(map, {
    cells: new Map(),
    sources: new Map([['source', () => 'secret']]),
    issues: [],
  });
  const connector = {
    id: 'edge',
    type: 'connector',
    liveLabel: 'secret',
    yMap: new Map([['text', 'static']]),
  };
  const store = {
    id: 'dest',
    spaceDoc,
    getBlocksByFlavour: () => [{ model: { elementModels: [connector] } }],
  } as unknown as Store;
  candidate.mockResolvedValue(['dest']);
  read.mockImplementation(async (_, _id, run) => run(store, 'dest'));
  verify.mockImplementation(async (_, ids: string[]) => {
    if (ids.includes('source')) throw new Error('source revoked');
  });
  const access = {
    check: () => {},
    docs: { list: { doc$: () => ({ value: undefined }) } },
  } as unknown as Access;
  try {
    await expect(
      searchDocuments(access, { query: 'secret', types: ['connector'] })
    ).rejects.toThrow('source revoked');
    expect(verify).toHaveBeenCalledWith(access, ['dest', 'source']);
  } finally {
    publish(map, undefined);
    spaceDoc.destroy();
  }
});

it('rechecks a group-only projected title source before returning search results', async () => {
  const spaceDoc = new Doc();
  const map = spreadsheetMap(spaceDoc);
  publish(map, {
    cells: new Map(),
    sources: new Map([['source', () => 'secret title']]),
    issues: [],
  });
  const group = Object.create(GroupElementModel.prototype);
  Object.defineProperties(group, {
    id: { value: 'group' },
    type: { value: 'group' },
    displayTitle: { value: 'secret title' },
  });
  const store = {
    id: 'dest',
    spaceDoc,
    getBlocksByFlavour: () => [{ model: { elementModels: [group] } }],
  } as unknown as Store;
  candidate.mockResolvedValue(['dest']);
  read.mockImplementation(async (_, __, run) => run(store, 'dest'));
  verify.mockImplementation(async (_, ids: string[]) => {
    if (ids.includes('source')) throw new Error('source revoked');
  });
  const access = {
    check: () => {},
    docs: { list: { doc$: () => ({ value: undefined }) } },
  } as unknown as Access;
  try {
    await expect(
      searchDocuments(access, { query: 'secret', types: ['group'] })
    ).rejects.toThrow('source revoked');
    expect(verify).toHaveBeenCalledWith(access, ['dest', 'source']);
  } finally {
    publish(map, undefined);
    spaceDoc.destroy();
  }
});
