import { AuthService } from '@affine/core/modules/cloud';
import { DocsService } from '@affine/core/modules/doc';
import { GuardService } from '@affine/core/modules/permissions';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { apis, events, type LocalMcpRequest } from '@affine/electron-api';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useEffect } from 'react';

import { executeTool, McpError } from './documents';

type Session = {
  codex: string;
  client: string;
  node: string;
  session: string;
  writable: boolean;
};
const connections = new WeakMap<DocsService, Connection>();

class Connection {
  readonly state$ = new LiveData<Session | null>(null);
  private generation = 0;
  private writeVersion = 0;
  private unsubscribe?: () => void;

  constructor(
    private readonly docs: DocsService,
    private readonly guard: GuardService
  ) {}

  async start(workspace: string) {
    if (!apis?.localMcp || !events?.localMcp || this.state$.value) return;
    const generation = ++this.generation;
    const config = await apis.localMcp.start(workspace);
    if (!config) throw new Error('Already in use');
    if (generation !== this.generation) {
      await apis.localMcp.stop(config.session);
      return;
    }
    this.unsubscribe = events.localMcp.request(request => {
      if (request.session === this.state$.value?.session) {
        this.respond(request).catch(() => this.stop());
      }
    });
    this.state$.next({ ...config, writable: false });
  }

  async setWrite(writable: boolean) {
    const current = this.state$.value;
    if (!current) return;
    // Revoke first, including requests still waiting on a document load.
    if (!writable) {
      this.writeVersion++;
      this.state$.next({ ...current, writable: false });
    }
    if (!(await apis?.localMcp.setWrite(current.session, writable))) {
      this.stop();
      throw new Error('Disconnected');
    }
    if (this.state$.value?.session === current.session)
      this.state$.next({ ...current, writable });
  }

  stop() {
    this.generation++;
    const current = this.state$.value;
    this.state$.next(null);
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (current) void apis?.localMcp.stop(current.session).catch(() => {});
  }

  private async respond({ session, requestId, call }: LocalMcpRequest) {
    const deadline = Date.now() + 20000;
    const version = this.writeVersion;
    const check = (write = false) => {
      const state = this.state$.value;
      if (
        state?.session !== session ||
        (write && (!state.writable || version !== this.writeVersion)) ||
        Date.now() > deadline
      )
        throw new McpError('Access expired or disabled.');
    };
    let failed = false;
    let text: string;
    try {
      text = JSON.stringify(
        await executeTool({ docs: this.docs, guard: this.guard, check }, call)
      );
    } catch (error) {
      failed = true;
      text =
        error instanceof McpError
          ? error.message
          : 'Document unavailable. Check access and sync status.';
    }
    if (this.state$.value?.session === session)
      await apis?.localMcp.reply({ session, requestId, text, failed });
  }
}

export function useLocalMcp() {
  const docs = useService(DocsService);
  const guard = useService(GuardService);
  const workspace = useService(WorkspaceService).workspace;
  const account = useLiveData(useService(AuthService).session.account$);
  const scope = JSON.stringify([workspace.flavour, workspace.id, account?.id]);
  let connection = connections.get(docs);
  if (!connection) {
    connection = new Connection(docs, guard);
    connections.set(docs, connection);
  }
  return { connection, scope };
}

// Settings can close without ending the session. Leaving the workspace or
// switching accounts must revoke access even when the settings panel is gone.
export function LocalMcpLifetime() {
  const { connection, scope } = useLocalMcp();
  useEffect(() => () => connection.stop(), [connection, scope]);
  return null;
}
