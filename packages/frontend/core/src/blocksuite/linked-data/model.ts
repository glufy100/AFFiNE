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

export const linkedDataFlavour = 'affine:linked-data';
export const layouts = ['table', 'list', 'gallery'] as const;
export type Layout = (typeof layouts)[number];
export type Order = 'original' | 'asc' | 'desc';
export type Source = {
  workspaceId: string;
  docId: string;
  blockId: string;
};

// Only the reference and the view settings belong to the destination.
// Source content never becomes part of a shared page or its snapshot.
export type LinkedProps = {
  kind: 'database' | 'sync';
  source: Source | null;
  layout: Layout;
  filter: string;
  order: Order;
};

export class LinkedDataModel extends BlockModel<LinkedProps> {}

const schema = defineBlockSchema({
  flavour: linkedDataFlavour,
  props: (): LinkedProps => ({
    kind: 'database',
    source: null,
    layout: 'table',
    filter: '',
    order: 'original',
  }),
  metadata: {
    role: 'content',
    version: 1,
    parent: ['affine:note', 'affine:column'],
    children: [],
  },
  toModel: () => new LinkedDataModel(),
});

export class LinkedDataStoreExtension extends StoreExtensionProvider {
  override name = 'affine-linked-data-store';

  override setup(context: StoreExtensionContext) {
    super.setup(context);
    context.register(BlockSchemaExtension(schema));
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
