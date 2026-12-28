import { DocsService } from '@affine/core/modules/doc';
import { EditorService } from '@affine/core/modules/editor';
import { GuardService } from '@affine/core/modules/permissions';
import {
  type ViewExtensionContext,
  ViewExtensionProvider,
} from '@blocksuite/affine/ext-loader';
import { nativeTemplateInsert } from '@blocksuite/affine/gfx/template';
import { Bound } from '@blocksuite/affine/global/gfx';
import { NoteDisplayMode } from '@blocksuite/affine/model';
import { BlockViewExtension, FlavourExtension } from '@blocksuite/affine/std';
import { GfxControllerIdentifier } from '@blocksuite/affine/std/gfx';
import {
  SlashMenuConfigExtension,
  type SlashMenuContext,
} from '@blocksuite/affine/widgets/slash-menu';
import {
  ChartPanelIcon,
  DatabaseListViewIcon,
  DatabaseTableViewIcon,
  GridIcon,
  LinkBlockIcon,
  PlayIcon,
} from '@blocksuite/icons/lit';
import { FrameworkProvider } from '@toeverything/infra';
import { literal } from 'lit/static-html.js';
import { z } from 'zod';

import { linkedConfig, LinkedDataBlock } from './block';
import { ActionButtonBlock } from './button';
import { label } from './labels';
import { buttonFlavour, type Layout, linkedDataFlavour } from './model';

function insert(
  { std, model }: SlashMenuContext,
  layout: Layout | 'sync' | 'button'
) {
  const { store } = std;
  const parent = model.parent;
  const flavour = layout === 'button' ? buttonFlavour : linkedDataFlavour;
  if (
    store.readonly ||
    !parent ||
    !store.schema.isValid(flavour, parent.flavour)
  )
    return;
  const index = parent.children.indexOf(model);
  if (index < 0) return;
  store.captureSync();
  store.transact(() => {
    if (layout === 'button') {
      store.addBlock(buttonFlavour, {}, parent, index + 1);
    } else {
      const sync = layout === 'sync';
      store.addBlock(
        linkedDataFlavour,
        { kind: sync ? 'sync' : 'database', layout: sync ? 'table' : layout },
        parent,
        index + 1
      );
    }
    // Keep an editable line after the embed and never discard typed content.
    if (index === parent.children.length - 1)
      store.addBlock('affine:paragraph', {}, parent);
    if (
      model.flavour === 'affine:paragraph' &&
      !model.text?.length &&
      !model.children.length
    )
      store.deleteBlock(model);
  });
  store.captureSync();
}

const slash = SlashMenuConfigExtension('affine-linked-data', {
  items: ({ std, model }) => {
    if (
      std.store.readonly ||
      !model.parent ||
      !std.store.schema.isValid(linkedDataFlavour, model.parent.flavour)
    )
      return [];
    return [
      {
        name: label('linked'),
        icon: DatabaseTableViewIcon(),
        group: '7_Database@3',
        description: label('linkDescription'),
        searchAlias: ['linkeddb', 'linked database', 'base liée', 'base liee'],
        action: ctx => insert(ctx, 'table'),
      },
      {
        name: label('listView'),
        icon: DatabaseListViewIcon(),
        group: '7_Database@4',
        description: label('linkDescription'),
        searchAlias: ['listview', 'vue liste', 'liste'],
        action: ctx => insert(ctx, 'list'),
      },
      {
        name: label('galleryView'),
        icon: GridIcon(),
        group: '7_Database@5',
        description: label('linkDescription'),
        searchAlias: ['gallery', 'galerie'],
        action: ctx => insert(ctx, 'gallery'),
      },
      {
        name: label('dashboard'),
        icon: ChartPanelIcon(),
        group: '7_Database@6',
        description: label('dashboardInfo'),
        searchAlias: ['dashboard', 'tableau de bord', 'indicateur'],
        action: ctx => insert(ctx, 'dashboard'),
      },
      ...(['gantt', 'calendar', 'kanban'] as const).map(layout => ({
        name: label(layout),
        icon: ChartPanelIcon(),
        group: '7_Database@7' as const,
        description: label('ganttInfo'),
        searchAlias: [layout, 'planning', 'calendrier', 'schedule'],
        action: (ctx: SlashMenuContext) => insert(ctx, layout),
      })),
      {
        name: label('actionButton'),
        icon: PlayIcon(),
        group: '3_Layout@3',
        description: label('buttonInfo'),
        searchAlias: [
          'button',
          'bouton',
          'action',
          'automation',
          'automatisation',
        ],
        action: ctx => insert(ctx, 'button'),
      },
      {
        name: label('synced'),
        icon: LinkBlockIcon(),
        group: '3_Layout@2',
        description: label('syncDescription'),
        searchAlias: ['sync', 'synced block', 'bloc synchronisé', 'synchro'],
        action: ctx => insert(ctx, 'sync'),
      },
    ];
  },
});

const nativeSchedules = nativeTemplateInsert({
  insert(std, template, bound) {
    const layout =
      template.name === 'Gantt Chart'
        ? 'gantt'
        : template.name === 'Monthly Calendar'
          ? 'calendar'
          : template.name === 'Project Tracking Kanban'
            ? 'kanban'
            : undefined;
    const { store } = std;
    if (
      !layout ||
      store.readonly ||
      !store.root ||
      !store.schema.isValid(linkedDataFlavour, 'affine:note')
    )
      return false;
    const root = store.root;
    const box = new Bound(bound.x, bound.y, 860, 460);
    store.captureSync();
    let id = '';
    store.transact(() => {
      id = store.addBlock(
        'affine:note',
        {
          xywh: box.serialize(),
          displayMode: NoteDisplayMode.EdgelessOnly,
        },
        root.id
      );
      store.addBlock(linkedDataFlavour, { kind: 'database', layout }, id);
    });
    store.captureSync();
    const gfx = std.getOptional(GfxControllerIdentifier);
    gfx?.viewport.setViewportByBound(box, [20, 20, 20, 20], true);
    gfx?.selection.set({ elements: [id], editing: true });
    return true;
  },
});

const optionsSchema = z.object({
  framework: z.instanceof(FrameworkProvider).optional(),
});
type Options = z.infer<typeof optionsSchema>;

export class LinkedDataViewExtension extends ViewExtensionProvider<Options> {
  override name = 'affine-linked-data-view';
  override schema = optionsSchema;

  override effect() {
    super.effect();
    customElements.define('affine-linked-data', LinkedDataBlock);
    customElements.define('affine-action-button', ActionButtonBlock);
  }

  override setup(context: ViewExtensionContext, options?: Options) {
    super.setup(context, options);
    context.register([
      FlavourExtension(buttonFlavour),
      BlockViewExtension(buttonFlavour, () => literal`affine-action-button`),
      FlavourExtension(linkedDataFlavour),
      BlockViewExtension(linkedDataFlavour, () => literal`affine-linked-data`),
    ]);
    const framework = options?.framework;
    if (
      !framework ||
      this.isPreview(context.scope) ||
      framework.getOptional(EditorService)?.editor.isSharedMode
    )
      return;
    const docs = framework.getOptional(DocsService);
    const guard = framework.getOptional(GuardService);
    if (docs && guard)
      context.register([linkedConfig({ docs, guard }), slash, nativeSchedules]);
  }
}
