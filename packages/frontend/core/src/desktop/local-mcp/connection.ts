import { AuthService } from '@affine/core/modules/cloud';
import {
  CollectionService,
  PinnedCollectionService,
} from '@affine/core/modules/collection';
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
import { firstValueFrom } from 'rxjs';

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

  private pending = Promise.resolve();
  start(workspace: string, restore = false) {
    const generation = this.generation;
    const result = this.pending.then(async () => {
      if (generation === this.generation) await this.open(workspace, restore);
    });
    this.pending = result.catch(() => {});
    return result;
  }

  private async open(workspace: string, restore: boolean) {
    if (!apis?.localMcp || !events?.localMcp || this.state$.value) return;
    const generation = this.generation;
    const config = await apis.localMcp.start(workspace, restore);
    if (!config && restore) return;
    if (!config) throw new Error('Already in use');
    if (generation !== this.generation) {
      await apis.localMcp.stop(config.session);
      return;
    }
    this.log = new SessionLog();
    this.unsubscribe = events.localMcp.request(request => {
      if (request.session === this.state$.value?.session) {
        this.respond(request)
          .catch(() => this.stop())
          .catch(() => {});
      }
    });
    this.state$.next({
      ...config,
      grants: config.grants,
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
      await this.stop();
      throw new Error('Disconnected');
    }
    if (this.state$.value?.session === current.session)
      this.state$.next({ ...current, grants });
  }

  stop(disable = false) {
    this.log.close();
    this.generation++;
    const current = this.state$.value;
    this.state$.next(null);
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (current) return apis?.localMcp.stop(current.session, disable);
    return;
  }

  private async respond({
    session,
    requestId,
    call,
    permission,
    requiredGrants,
  }: LocalMcpRequest) {
    const previous = this.log.entries[0];
    const deadline = Date.now() + 20000;
    const required =
      requiredGrants ?? (permission === 'read' ? [] : [permission]);
    const versions = { ...this.versions };
    const check = (write = false) => {
      const state = this.state$.value;
      if (
        state?.session !== session ||
        (write && permission === 'read') ||
        required.some(
          key => !state.grants[key] || versions[key] !== this.versions[key]
        ) ||
        Date.now() > deadline
      )
        throw new McpError('Access expired or disabled.', 'ACCESS_EXPIRED');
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
      if (
        permission !== 'read' &&
        call.name !== 'batch_documents' &&
        call.name !== 'layout_canvas' &&
        this.log.entries[0] === previous &&
        !('preview' in call.args && call.args.preview) &&
        !(
          (call.name === 'batch_canvas' ||
            call.name === 'batch_blocks' ||
            call.name === 'batch_spreadsheet' ||
            call.name === 'bind_canvas_label' ||
            call.name === 'bind_connector_property' ||
            call.name === 'bind_shape_property' ||
            call.name === 'change_database_representation' ||
            call.name === 'recover_database_authority' ||
            call.name === 'change_todo_representation' ||
            call.name === 'change_native_source_lock' ||
            call.name === 'change_pinned_database_cell' ||
            call.name === 'recover_todo_authority' ||
            call.name === 'place_canvas_group_instance' ||
            call.name === 'change_canvas_group_member' ||
            call.name === 'change_canvas_group_linked_cell' ||
            call.name === 'create_report_template' ||
            call.name === 'change_cell_representation') &&
          call.args.preview !== false
        )
      )
        this.log.record(call);
      // A file preview or a sync wait may finish after the grant expires.
      check();
    } catch (error) {
      failed = true;
      image = undefined;
      text = JSON.stringify({
        error:
          error instanceof McpError
            ? { code: error.code, message: error.message, ...error.details }
            : {
                code: 'UNAVAILABLE',
                message: 'Document unavailable. Check access and sync status.',
              },
      });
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
    workspaceId: workspace.id,
    status: async () => {
      const state = await firstValueFrom(workspace.engine.doc.state$);
      return {
        workspaceId: workspace.id,
        name: workspace.name$.value,
        flavour: workspace.flavour,
        sync:
          workspace.flavour === 'local'
            ? { state: 'local' }
            : {
                state:
                  state.syncRetrying || state.syncErrorMessage
                    ? 'error'
                    : state.synced
                      ? 'synced'
                      : 'pending',
                pending: state.syncing,
                online: navigator.onLine,
              },
      };
    },
    tags: useService(TagService),
    favorites: useService(FavoriteService),
    collections: useService(CollectionService),
    pinned: useService(PinnedCollectionService),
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
  useEffect(() => {
    void connection.start(scope, true).catch(() => {});
    return () => {
      void connection.stop()?.catch(() => {});
    };
  }, [connection, scope]);
  return null;
}
