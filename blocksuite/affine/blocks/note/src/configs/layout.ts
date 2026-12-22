import { ParagraphBlockModel } from '@blocksuite/affine-model';
import { focusTextModel } from '@blocksuite/affine-rich-text';
import type {
  SlashMenuContext,
  SlashMenuItem,
} from '@blocksuite/affine-widget-slash-menu';
import { SplitViewIcon, ToggleRightIcon } from '@blocksuite/icons/lit';

function insertColumns({ std, model }: SlashMenuContext, count: number) {
  const { store } = std;
  const note = model.parent;
  if (store.readonly || note?.flavour !== 'affine:note') return;
  const index = note.children.indexOf(model);
  if (index < 0 || !store.schema.isValid(model.flavour, 'affine:column'))
    return;
  const last = index === note.children.length - 1;

  store.captureSync();
  // The new column model is available after the insertion transaction.
  // Keep the following move in the same undo group.
  let firstId = '';
  store.transact(() => {
    const row = store.addBlock('affine:columns', {}, note, index);
    firstId = store.addBlock('affine:column', {}, row);
    for (let i = 1; i < count; i++) {
      const column = store.addBlock('affine:column', {}, row);
      store.addBlock('affine:paragraph', {}, column);
    }
    if (last) store.addBlock('affine:paragraph', {}, note);
  });
  const first = store.getModelById(firstId);
  if (!first) return;
  store.moveBlocks([model], first);
  store.captureSync();
  focusTextModel(std, model.id, model.text?.length);
}

function toggleSection(
  { std, model }: SlashMenuContext,
  type: 'text' | 'h1' | 'h2' | 'h3'
) {
  const { store } = std;
  if (store.readonly || !(model instanceof ParagraphBlockModel)) return;
  store.captureSync();
  store.transact(() => {
    store.updateBlock(model, { type, foldable: true, collapsed: false });
    // A heading folds the following section. A plain toggle owns its body.
    if (type === 'text' && !model.children.length)
      store.addBlock('affine:paragraph', {}, model);
  });
  focusTextModel(std, model.id, model.props.text.length);
}

export const layoutItems: SlashMenuItem[] = [
  {
    name: 'Columns',
    group: '3_Layout@0',
    icon: SplitViewIcon(),
    when: ({ model, std }) =>
      model.parent?.flavour === 'affine:note' &&
      std.store.schema.isValid('affine:columns', 'affine:note') &&
      std.store.schema.isValid(model.flavour, 'affine:column'),
    subMenu: [2, 3, 4, 5].map((count): SlashMenuItem => ({
      name: `${count} Columns`,
      searchAlias: [`${count}col`, `${count} colonnes`, 'colonnes'],
      icon: SplitViewIcon(),
      description:
        'Place this block in the first column and add space beside it.',
      action: ctx => insertColumns(ctx, count),
    })),
  },
  {
    name: 'Foldable sections',
    group: '3_Layout@1',
    icon: ToggleRightIcon(),
    when: ({ model }) =>
      model instanceof ParagraphBlockModel &&
      [
        'affine:note',
        'affine:column',
        'affine:list',
        'affine:paragraph',
      ].includes(model.parent?.flavour ?? ''),
    subMenu: (['text', 'h1', 'h2', 'h3'] as const).map(
      (type, index): SlashMenuItem => ({
        name: index ? `Toggle Heading ${index}` : 'Toggle',
        searchAlias: index
          ? [
              `toggle h${index}`,
              `titre dépliant ${index}`,
              `titre repliable ${index}`,
            ]
          : ['dépliant', 'depliant', 'repliable', 'foldable'],
        icon: ToggleRightIcon(),
        description: index
          ? 'Fold the section under this heading.'
          : 'Show or hide nested blocks.',
        action: ctx => toggleSection(ctx, type),
      })
    ),
  },
];
