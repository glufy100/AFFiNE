import { EventEmitter } from 'node:events';

import type { IpcMainInvokeEvent } from 'electron';
import { expect, it, vi } from 'vitest';

import { localMcpHandlers } from '../../src/main/local-mcp/handlers';

vi.mock('electron', () => ({ app: { getPath: () => '/temporary' } }));
vi.mock('../../src/main/cleanup', () => ({ beforeAppQuit: vi.fn() }));
vi.mock('../../src/shared/type', () => ({ LOCAL_MCP_CHANNEL: 'local-test' }));
vi.mock('../../src/main/local-mcp/server', () => ({
  clientPath: (_root: string, workspace: string) => workspace,
  LocalMcpServer: class {
    readonly session = crypto.randomUUID();
    async start() {
      return { session: this.session };
    }
    setGrants = vi.fn();
    stop = vi.fn();
  },
}));
vi.mock('../../src/main/local-mcp/preferences', () => ({
  normalize: (v: unknown) => v,
  readOnly: { create: false, edit: false, delete: false },
  remember: vi.fn(),
  readPreference: () => null,
}));
function makeTab() {
  const mainFrame = {};
  const sender = Object.assign(new EventEmitter(), { mainFrame });
  const event = {
    sender,
    senderFrame: mainFrame,
  } as unknown as IpcMainInvokeEvent;
  return { event, sender };
}
it('binds parallel endpoints to their original tabs and stops each independently', async () => {
  const a = makeTab(),
    b = makeTab();
  const scope = JSON.stringify(['local', 'first']);
  const one = await localMcpHandlers.start(a.event, scope);
  const grants = { create: true, edit: false, delete: false };
  if (!one) throw new Error('First tab unavailable');
  expect(await localMcpHandlers.start(b.event, scope)).toBeNull();
  const two = await localMcpHandlers.start(
    b.event,
    JSON.stringify(['local', 'second'])
  );
  if (!two) throw new Error('Second tab unavailable');
  try {
    expect(localMcpHandlers.setGrants(a.event, two.session, grants)).toBe(
      false
    );
    localMcpHandlers.stop(b.event, one.session);
    expect(localMcpHandlers.setGrants(a.event, one.session, grants)).toBe(true);
    a.sender.emit('destroyed');
    expect(localMcpHandlers.setGrants(a.event, one.session, grants)).toBe(
      false
    );
    expect(localMcpHandlers.setGrants(b.event, two.session, grants)).toBe(true);
    b.sender.emit('did-start-navigation', {
      isMainFrame: true,
      isSameDocument: false,
    });
    expect(localMcpHandlers.setGrants(b.event, two.session, grants)).toBe(
      false
    );
  } finally {
    localMcpHandlers.stop(a.event, one.session);
    localMcpHandlers.stop(b.event, two.session);
  }
});
