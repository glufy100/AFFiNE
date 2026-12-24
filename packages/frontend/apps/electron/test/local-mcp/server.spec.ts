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

describe('local MCP', () => {
  it('advertises only the allowed tools and rejects write calls in read-only mode', () => {
    expect(describeTools(false).map(t => t.name)).toEqual([
      'list_documents',
      'doc_search',
      'read_document',
      'read_spreadsheet',
    ]);
    const args = { docId: 'note', text: 'hello' };
    expect(parseCall('append_to_document', args, false)).toBeUndefined();
    expect(parseCall('append_to_document', args, true)?.args).toEqual(args);
    expect(
      parseCall('create_document', { title: 'hello', text: 'body' }, false)
    ).toBeUndefined();
    expect(
      parseCall('delete_document', { docId: 'note' }, true)
    ).toBeUndefined();
  });

  it('refuses arbitrary workspace selectors and invalid or oversized arguments', () => {
    expect(
      parseCall('list_documents', { workspace: 'other' }, true)
    ).toBeUndefined();
    expect(parseCall('doc_search', { query: '  ' }, false)).toBeUndefined();
    expect(
      parseCall('read_document', { docId: 'note', offset: -1 }, false)
    ).toBeUndefined();
    expect(
      parseCall(
        'create_document',
        { title: 'x', text: 'a'.repeat(12001) },
        true
      )
    ).toBeUndefined();
    expect(
      parseCall('read_spreadsheet', { docId: 'note', range: 'A1:B3' }, false)
        ?.name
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
      server.setWrite(true);
      expect(await send('invalid')).toBe('');
      expect(dispatch).not.toHaveBeenCalled();
      dispatch.mockImplementationOnce(({ requestId }) =>
        server.reply(requestId, 'ok', false)
      );
      expect(JSON.parse(await send(token)).content[0].text).toBe('ok');
      server.setWrite(false);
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
