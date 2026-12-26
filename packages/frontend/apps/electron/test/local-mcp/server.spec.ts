import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { clientPath, LocalMcpServer } from '../../src/main/local-mcp/server';
import { describeTools, parseCall } from '../../src/main/local-mcp/tools';

const read = { create: false, edit: false, delete: false };
const create = { ...read, create: true };
describe('local MCP', () => {
  it('advertises only the allowed tools and rejects write calls in read-only mode', () => {
    expect(describeTools(read).map(t => t.name)).toEqual(
      expect.arrayContaining([
        'list_documents',
        'doc_search',
        'read_document',
        'read_spreadsheet',
      ])
    );
    const args = { docId: 'note', text: 'hello' };
    expect(parseCall('append_to_document', args, read)).toBeUndefined();
    expect(parseCall('append_to_document', args, create)?.call.args).toEqual(
      args
    );
    expect(
      parseCall('create_document', { title: 'hello', text: 'body' }, read)
    ).toBeUndefined();
    expect(
      parseCall('delete_document', { docId: 'note' }, create)
    ).toBeUndefined();
  });

  it('keeps creation, editing and deletion independent in discovery and execution', () => {
    const grants = { create: true, edit: true, delete: true };
    const catalog = describeTools(grants);
    expect(new Set(catalog.map(t => t.name)).size).toBe(catalog.length);
    expect(describeTools(read).every(t => t.annotations.readOnlyHint)).toBe(
      true
    );
    for (const [permission, name, args] of [
      ['create', 'create_document', { title: 'Item', text: 'body' }],
      [
        'edit',
        'write_cells',
        { docId: 'd', cells: [{ cell: 'A2', value: 42 }] },
      ],
      ['delete', 'trash_document', { docId: 'd', expectedTitle: 'Item' }],
    ] as const) {
      const allowed = { ...read, [permission]: true };
      const denied = { ...grants, [permission]: false };
      expect(describeTools(allowed).some(t => t.name === name)).toBe(true);
      expect(parseCall(name, args, allowed)?.permission).toBe(permission);
      expect(describeTools(denied).some(t => t.name === name)).toBe(false);
      expect(parseCall(name, args, denied)).toBeUndefined();
    }
  });

  it('only exposes synced workspace commands when supported, and enforces combined grants', () => {
    const full = { create: true, edit: true, delete: true };
    const local = describeTools(full);
    const synced = describeTools(full, true);
    expect(synced.length - local.length).toBe(5);
    expect(parseCall('get_sharing', { docId: 'x' }, full)).toBeUndefined();
    expect(
      parseCall('get_sharing', { docId: 'x' }, read, true)?.permission
    ).toBe('read');
    expect(
      parseCall(
        'undo_change',
        { docId: 'x', changeId: 'y' },
        { ...full, delete: false }
      )
    ).toBeUndefined();
    expect(
      parseCall(
        'run_button',
        { docId: 'x', blockId: 'b', expectedName: 'A' },
        { ...full, create: false }
      )
    ).toBeUndefined();
    for (const entry of synced)
      expect(JSON.stringify(entry.inputSchema)).not.toContain('"items":[');
    expect(
      parseCall(
        'draw_path',
        {
          docId: 'x',
          points: [
            [1, 3],
            [2, 4, 5],
          ],
          width: 1,
          color: '#123456',
        },
        full
      )
    ).toBeUndefined();
  });

  it('refuses arbitrary workspace selectors and invalid or oversized arguments', () => {
    expect(
      parseCall('list_documents', { workspace: 'other' }, create)
    ).toBeUndefined();
    expect(parseCall('doc_search', { query: '  ' }, read)).toBeUndefined();
    expect(
      parseCall('read_document', { docId: 'note', offset: -1 }, read)
    ).toBeUndefined();
    expect(
      parseCall(
        'create_document',
        { title: 'x', text: 'a'.repeat(12001) },
        create
      )
    ).toBeUndefined();
    expect(
      parseCall('read_spreadsheet', { docId: 'note', range: 'A1:B3' }, read)
        ?.call.name
    ).toBe('read_spreadsheet');
  });

  it('authenticates requests, rechecks revoked writes and removes the endpoint on stop', async () => {
    const root = mkdtempSync(join(tmpdir(), 'affine-mcp-test-'));
    const dir = clientPath(root, 'workspace-a');
    expect(dir).not.toEqual(clientPath(root, 'workspace-b'));
    const dispatch = vi.fn();
    const server = new LocalMcpServer(dir, dispatch);
    const file = join(dir, 'session.json');
    try {
      await server.start(fileURLToPath(import.meta.url));
      if (process.platform !== 'win32')
        expect(statSync(file).mode & 0o077).toBe(0);
      const { path, token } = JSON.parse(readFileSync(file, 'utf8'));
      const send = (secret: string) => {
        return new Promise<string>((resolve, reject) => {
          const socket = connect({ path });
          let result = '';
          socket.on('error', reject);
          socket.on('data', data => (result += data.toString()));
          socket.on('end', () => resolve(result));
          socket.on('connect', () => {
            socket.write(
              JSON.stringify({
                token: secret,
                method: 'tools/call',
                params: {
                  name: 'create_document',
                  arguments: { title: 'Title', text: 'hello' },
                },
              }) + '\n'
            );
          });
        });
      };
      server.setGrants(create);
      expect(await send('invalid')).toBe('');
      expect(dispatch).not.toHaveBeenCalled();
      dispatch.mockImplementationOnce(({ requestId }) =>
        server.reply(requestId, 'ok', false)
      );
      expect(JSON.parse(await send(token)).content[0].text).toBe('ok');
      server.setGrants(read);
      expect(JSON.parse(await send(token)).isError).toBe(true);
      expect(dispatch).toHaveBeenCalledTimes(1);
      server.stop();
      expect(existsSync(file)).toBe(false);
    } finally {
      server.stop();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
