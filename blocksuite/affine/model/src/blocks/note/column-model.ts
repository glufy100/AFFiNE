import {
  BlockModel,
  BlockSchemaExtension,
  defineBlockSchema,
} from '@blocksuite/store';

// Keep widths on the columns so moving a column also moves its size.
// Content stays in the normal block tree for editing, history and sync.
export class ColumnBlockModel extends BlockModel<{ weight: number }> {}

export const ColumnBlockSchema = defineBlockSchema({
  flavour: 'affine:column',
  props: () => ({ weight: 1 }),
  metadata: {
    version: 1,
    role: 'hub',
    parent: ['affine:columns'],
    children: ['@content', 'affine:database', 'affine:callout'],
  },
  toModel: () => new ColumnBlockModel(),
});

export class ColumnsBlockModel extends BlockModel {}

export const ColumnsBlockSchema = defineBlockSchema({
  flavour: 'affine:columns',
  metadata: {
    version: 1,
    role: 'hub',
    parent: ['affine:note'],
    children: ['affine:column'],
  },
  toModel: () => new ColumnsBlockModel(),
});

export const ColumnBlockSchemaExtension =
  BlockSchemaExtension(ColumnBlockSchema);
export const ColumnsBlockSchemaExtension =
  BlockSchemaExtension(ColumnsBlockSchema);
