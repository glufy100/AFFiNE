import { join } from 'node:path';

import { app, type IpcMainInvokeEvent } from 'electron';

import { LOCAL_MCP_CHANNEL } from '../../shared/type';
import { beforeAppQuit } from '../cleanup';
import { clientPath, LocalMcpServer } from './server';
import type { Grants } from './tools';

type Owner = {
  sender: Electron.WebContents;
  directory: string;
  server: LocalMcpServer;
  stop: () => void;
};
// Each open workspace has its own private endpoint. A second tab may not
// take over the same directory or receive requests issued to the first.
const owners = new Map<string, Owner>();

function ownedBy(event: IpcMainInvokeEvent, session: string) {
  const owner = owners.get(session);
  if (owner?.sender === event.sender) return owner;
  return;
}

beforeAppQuit(() => {
  for (const owner of owners.values()) owner.stop();
});

export const localMcpHandlers = {
  async start(event: IpcMainInvokeEvent, workspace: string) {
    const { sender } = event;
    if (
      owners.size >= 8 ||
      !workspace ||
      typeof workspace !== 'string' ||
      event.senderFrame !== sender.mainFrame
    )
      return null;
    const directory = clientPath(app.getPath('userData'), workspace);
    if (
      [...owners.values()].some(
        o => o.directory === directory || o.sender === sender
      )
    )
      return null;
    let scope: unknown;
    try {
      scope = JSON.parse(workspace);
    } catch {
      return null;
    }
    if (
      !Array.isArray(scope) ||
      typeof scope[0] !== 'string' ||
      typeof scope[1] !== 'string'
    )
      return null;
    const [flavour] = scope;
    // Send document requests only to the tab that granted access. The normal
    // main-process event bus broadcasts to every subscribed tab.
    const server = new LocalMcpServer(
      directory,
      request => sender.send(LOCAL_MCP_CHANNEL, request),
      flavour !== 'local'
    );
    const navigate = (
      details: Electron.WebContentsDidStartNavigationEventParams
    ) => {
      if (details.isMainFrame && !details.isSameDocument) stop();
    };
    const stop = () => {
      if (!owners.delete(server.session)) return;
      sender.off('destroyed', stop);
      sender.off('did-start-navigation', navigate);
      sender.off('render-process-gone', stop);
      server.stop();
    };
    owners.set(server.session, { directory, sender, server, stop });
    sender.once('destroyed', stop);
    sender.on('did-start-navigation', navigate);
    sender.once('render-process-gone', stop);
    try {
      return await server.start(join(__dirname, 'local-mcp.js'));
    } catch {
      stop();
      throw new Error('Local MCP could not start');
    }
  },
  stop(event: IpcMainInvokeEvent, session: string) {
    ownedBy(event, session)?.stop();
  },
  setGrants(event: IpcMainInvokeEvent, session: string, grants: Grants) {
    const active = ownedBy(event, session);
    active?.server.setGrants(grants);
    return !!active;
  },
  reply(
    event: IpcMainInvokeEvent,
    reply: {
      session: string;
      requestId: string;
      text: string;
      failed: boolean;
      image?: string;
    }
  ) {
    ownedBy(event, reply.session)?.server.reply(
      reply.requestId,
      reply.text,
      reply.failed,
      reply.image
    );
  },
};
