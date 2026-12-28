import {
  type StoreExtensionContext,
  StoreExtensionProvider,
} from '@blocksuite/affine/ext-loader';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import {
  BlockModel,
  BlockSchemaExtension,
  defineBlockSchema,
} from '@blocksuite/affine/store';

import type { ButtonConfig } from './actions';
import type { Tile } from './dashboard-data';
import type { ScheduleFields } from './gantt-data';
import { NativeSourceAuthorityPolicyExtension } from './native-source-policy';

export const linkedDataFlavour = 'affine:linked-data';
export const layouts = [
  'table',
  'list',
  'gallery',
  'dashboard',
  'gantt',
  'calendar',
  'kanban',
] as const;
export type Layout = (typeof layouts)[number];
export function isScheduleLayout(
  layout: string
): layout is 'gantt' | 'calendar' | 'kanban' {
  return layout === 'gantt' || layout === 'calendar' || layout === 'kanban';
}
export type Order = 'original' | 'asc' | 'desc';
export type Source = {
  workspaceId: string;
  docId: string;
  blockId: string;
  sheet?: boolean;
};

// Only the reference and the view settings belong to the destination.
// Source content never becomes part of a shared page or its snapshot.
export type LinkedProps = {
  kind: 'database' | 'sync';
  source: Source | null;
  layout: Layout;
  filter: string;
  order: Order;
  tiles?: Tile[] | null;
  ganttFields?: ScheduleFields | null;
};

export class LinkedDataModel extends BlockModel<LinkedProps> {}

export const LinkedDataBlockSchema = defineBlockSchema({
  flavour: linkedDataFlavour,
  props: (): LinkedProps => ({
    kind: 'database',
    source: null,
    layout: 'table',
    filter: '',
    order: 'original',
    tiles: null,
    ganttFields: null,
  }),
  metadata: {
    role: 'content',
    version: 1,
    parent: ['affine:note', 'affine:column'],
    children: [],
  },
  toModel: () => new LinkedDataModel(),
});

export const buttonFlavour = 'affine:action-button';
type ButtonProps = { config: ButtonConfig | null };
export class ButtonModel extends BlockModel<ButtonProps> {}
export const ActionButtonBlockSchema = defineBlockSchema({
  flavour: buttonFlavour,
  props: (): ButtonProps => ({ config: null }),
  metadata: {
    role: 'content',
    version: 1,
    parent: ['affine:note', 'affine:column'],
    children: [],
  },
  toModel: () => new ButtonModel(),
});

export class LinkedDataStoreExtension extends StoreExtensionProvider {
  override name = 'affine-linked-data-store';

  override setup(context: StoreExtensionContext) {
    super.setup(context);
    context.register(BlockSchemaExtension(LinkedDataBlockSchema));
    context.register(NativeSourceAuthorityPolicyExtension);
    context.register(BlockSchemaExtension(ActionButtonBlockSchema));
  }
}

export function linkDatabase(model: DatabaseBlockModel, layout: Layout) {
  const { store } = model;
  if (store.readonly || !model.parent || store.getModelById(model.id) !== model)
    return;
  const source: Source = {
    workspaceId: store.workspace.id,
    docId: store.id,
    blockId: model.id,
  };
  store.captureSync();
  store.addSiblingBlocks(
    model,
    [{ flavour: linkedDataFlavour, source, layout }],
    'after'
  );
  store.captureSync();
}
