import { notify } from '@affine/component';
import { chartBlockFlavour } from '@affine/core/blocksuite/chart/model';
import { defaultTableChart } from '@affine/core/blocksuite/chart/table-source';
import { openDatabaseAuthorityDialog } from '@affine/core/blocksuite/linked-data/database-authority-dialog';
import { label } from '@affine/core/blocksuite/linked-data/labels';
import { linkDatabase } from '@affine/core/blocksuite/linked-data/model';
import {
  generateUrl,
  type UseSharingUrl,
} from '@affine/core/components/hooks/affine/use-share-url';
import { ServerService } from '@affine/core/modules/cloud';
import { DocsService } from '@affine/core/modules/doc';
import { EditorService } from '@affine/core/modules/editor';
import { GuardService } from '@affine/core/modules/permissions';
import { copyLinkToBlockStdScopeClipboard } from '@affine/core/utils/clipboard';
import { I18n } from '@affine/i18n';
import { track } from '@affine/track';
import {
  menu,
  type MenuOptions,
} from '@blocksuite/affine/components/context-menu';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import {
  ChartPanelIcon,
  DatabaseListViewIcon,
  GridIcon,
  LinkIcon,
} from '@blocksuite/icons/lit';
import type { FrameworkProvider } from '@toeverything/infra';

export function createDatabaseOptionsConfig(framework: FrameworkProvider) {
  return {
    configure: (model: DatabaseBlockModel, options: MenuOptions) => {
      const items = options.items;

      items.splice(
        2,
        0,
        menu.action({
          name: label('newDashboard'),
          prefix: ChartPanelIcon(),
          hide: () => model.store.readonly,
          select: () => linkDatabase(model, 'dashboard'),
        }),
        ...(['list', 'gallery'] as const).map(layout =>
          menu.action({
            name: label(layout === 'list' ? 'newList' : 'newGallery'),
            prefix: layout === 'list' ? DatabaseListViewIcon() : GridIcon(),
            hide: () => model.store.readonly,
            select: () => linkDatabase(model, layout),
          })
        ),
        menu.action({
          name: I18n['com.affine.spreadsheet.source-exclusive'](),
          hide: () =>
            model.store.readonly ||
            !framework.get(DocsService).localDatabaseAuthorityEnabled,
          select: () => {
            void openDatabaseAuthorityDialog(model, {
              docs: framework.get(DocsService),
              guard: framework.get(GuardService),
            }).catch(error => notify.error({ title: String(error) }));
          },
        }),
        createCopyLinkToBlockMenuItem(framework, model),
        menu.action({
          name: I18n['com.affine.spreadsheet.chart.create'](),
          prefix: ChartPanelIcon(),
          hide: () => model.store.readonly,
          select: () => {
            const { store } = model;
            const tableChart = defaultTableChart(store, 'bar', model.id);
            if (store.readonly || !tableChart) return;
            store.addSiblingBlocks(
              model,
              [{ flavour: chartBlockFlavour, tableChart }],
              'after'
            );
          },
        })
      );

      return options;
    },
  };
}

function createCopyLinkToBlockMenuItem(
  framework: FrameworkProvider,
  model: DatabaseBlockModel
) {
  return menu.action({
    name: 'Copy link to block',
    prefix: LinkIcon({ width: '20', height: '20' }),
    hide: () => {
      const { editor } = framework.get(EditorService);
      const mode = editor.mode$.value;
      return mode === 'edgeless';
    },
    select: () => {
      const serverService = framework.get(ServerService);
      const pageId = model.store.id;
      const { editor } = framework.get(EditorService);
      const mode = editor.mode$.value;

      if (mode === 'edgeless') return;

      const workspaceId = editor.doc.workspace.id;
      const options: UseSharingUrl = {
        workspaceId,
        pageId,
        mode,
        blockIds: [model.id],
      };

      const str = generateUrl({
        ...options,
        baseUrl: serverService.server.baseUrl,
      });
      if (!str) return;

      const type = model.flavour;
      const page = editor.editorContainer$.value;

      copyLinkToBlockStdScopeClipboard(str, page?.host?.std.clipboard)
        .then(success => {
          if (!success) return;

          notify.success({ title: I18n['Copied link to clipboard']() });
        })
        .catch(console.error);

      track.doc.editor.toolbar.copyBlockToLink({ type });
    },
  });
}
