import { join } from 'node:path';

import { app, type IpcMainInvokeEvent } from 'electron';

import { LOCAL_MCP_CHANNEL } from '../../shared/type';
import { beforeAppQuit } from '../cleanup';
import { clientPath, LocalMcpServer } from './server';

type Owner = {
  sender: Electron.WebContents;
  server: LocalMcpServer;
  stop: () => void;
};
let owner: Owner | undefined;

function ownedBy(event: IpcMainInvokeEvent, session: string) {
  if (owner?.sender === event.sender && owner.server.session === session)
    return owner;
  return;
}

beforeAppQuit(() => owner?.stop());

export const localMcpHandlers = {
  async start(event: IpcMainInvokeEvent, workspace: string) {
    const { sender } = event;
    if (
      owner ||
      !workspace ||
      typeof workspace !== 'string' ||
      event.senderFrame !== sender.mainFrame
    )
      return null;
    const directory = clientPath(app.getPath('userData'), workspace);
    // Send document requests only to the tab that granted access. The normal
    // main-process event bus broadcasts to every subscribed tab.
    const server = new LocalMcpServer(directory, request =>
      sender.send(LOCAL_MCP_CHANNEL, request)
    );
    const navigate = (
      details: Electron.WebContentsDidStartNavigationEventParams
    ) => {
      if (details.isMainFrame && !details.isSameDocument) stop();
    };
    const stop = () => {
      if (owner?.server !== server) return;
      owner = undefined;
      sender.off('destroyed', stop);
      sender.off('did-start-navigation', navigate);
      sender.off('render-process-gone', stop);
      server.stop();
    };
    owner = { sender, server, stop };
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
  setWrite(event: IpcMainInvokeEvent, session: string, writable: boolean) {
    const active = ownedBy(event, session);
    active?.server.setWrite(writable);
    return !!active;
  },
  reply(
    event: IpcMainInvokeEvent,
    reply: { session: string; requestId: string; text: string; failed: boolean }
  ) {
    ownedBy(event, reply.session)?.server.reply(
      reply.requestId,
      reply.text,
      reply.failed
    );
  },
};
