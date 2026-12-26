import { AuthService } from '@affine/core/modules/cloud';
import { CollectionService } from '@affine/core/modules/collection';
import { DocCommentManagerService } from '@affine/core/modules/comment/services/doc-comment-manager';
import { SnapshotHelper } from '@affine/core/modules/comment/services/snapshot-helper';
import { DocsService } from '@affine/core/modules/doc';
import { FavoriteService } from '@affine/core/modules/favorite';
import { OrganizeService } from '@affine/core/modules/organize';
import { GuardService } from '@affine/core/modules/permissions';
import { TagService } from '@affine/core/modules/tag';
import { WorkspaceService } from '@affine/core/modules/workspace';
import { apis, events, type LocalMcpRequest } from '@affine/electron-api';
import { LiveData, useLiveData, useService } from '@toeverything/infra';
import { useEffect } from 'react';

import type { Services } from './access';
import { executeTool, McpError } from './documents';
import { SessionLog } from './session';

type Permission = Exclude<LocalMcpRequest['permission'], 'read'>;
type Session = {
  codex: string;
  client: string;
  node: string;
  session: string;
  grants: Record<Permission, boolean>;
};
const connections = new WeakMap<DocsService, Connection>();

class Connection {
  readonly state$ = new LiveData<Session | null>(null);
  private log = new SessionLog();
  private generation = 0;
  private readonly versions = { create: 0, edit: 0, delete: 0 };
  private unsubscribe?: () => void;

  constructor(
    private readonly docs: DocsService,
    private readonly guard: GuardService,
    private readonly organize: OrganizeService,
    private readonly services: Services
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
    this.log = new SessionLog();
    this.unsubscribe = events.localMcp.request(request => {
      if (request.session === this.state$.value?.session) {
        this.respond(request).catch(() => this.stop());
      }
    });
    this.state$.next({
      ...config,
      grants: { create: false, edit: false, delete: false },
    });
  }

  async setPermission(permission: Permission, enabled: boolean) {
    const current = this.state$.value;
    if (!current) return;
    const grants = { ...current.grants, [permission]: enabled };
    // Invalidate pending operations even if access is granted again immediately.
    if (!enabled) {
      this.versions[permission]++;
      this.log.reset();
      this.state$.next({ ...current, grants });
    }
    if (!(await apis?.localMcp.setGrants(current.session, grants))) {
      this.stop();
      throw new Error('Disconnected');
    }
    if (this.state$.value?.session === current.session)
      this.state$.next({ ...current, grants });
  }

  stop() {
    this.log.close();
    this.generation++;
    const current = this.state$.value;
    this.state$.next(null);
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (current) void apis?.localMcp.stop(current.session).catch(() => {});
  }

  private async respond({
    session,
    requestId,
    call,
    permission,
  }: LocalMcpRequest) {
    const previous = this.log.entries[0];
    const deadline = Date.now() + 20000;
    const version = permission === 'read' ? 0 : this.versions[permission];
    const check = (write = false) => {
      const state = this.state$.value;
      if (
        state?.session !== session ||
        (write && permission === 'read') ||
        (permission !== 'read' &&
          (!state.grants[permission] ||
            version !== this.versions[permission])) ||
        Date.now() > deadline
      )
        throw new McpError('Access expired or disabled.');
    };
    let failed = false;
    let text: string;
    let image: string | undefined;
    try {
      text = JSON.stringify(
        await executeTool(
          {
            docs: this.docs,
            guard: this.guard,
            organize: this.organize,
            session: this.log,
            services: this.services,
            grants: () =>
              this.state$.value?.session === session
                ? this.state$.value.grants
                : { create: false, edit: false, delete: false },
            check,
            setImage: data => {
              image = data;
            },
          },
          call
        )
      );
      if (permission !== 'read' && this.log.entries[0] === previous)
        this.log.record(call);
      // A file preview or a sync wait may finish after the grant expires.
      check();
    } catch (error) {
      failed = true;
      text =
        error instanceof McpError
          ? error.message
          : 'Document unavailable. Check access and sync status.';
    }
    if (this.state$.value?.session === session)
      await apis?.localMcp.reply({ session, requestId, text, failed, image });
  }
}

export function useLocalMcp() {
  const docs = useService(DocsService);
  const guard = useService(GuardService);
  const organize = useService(OrganizeService);
  const workspace = useService(WorkspaceService).workspace;
  const services = {
    tags: useService(TagService),
    favorites: useService(FavoriteService),
    collections: useService(CollectionService),
    comments: useService(DocCommentManagerService),
    snapshots: useService(SnapshotHelper),
    synced: workspace.flavour !== 'local',
  };
  const account = useLiveData(useService(AuthService).session.account$);
  const scope = JSON.stringify([workspace.flavour, workspace.id, account?.id]);
  let connection = connections.get(docs);
  if (!connection) {
    connection = new Connection(docs, guard, organize, services);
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
