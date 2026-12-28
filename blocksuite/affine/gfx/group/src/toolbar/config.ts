import { toast } from '@blocksuite/affine-components/toast';
import {
  DEFAULT_NOTE_HEIGHT,
  GroupElementModel,
  hasBoundGroupTitle,
  NoteBlockModel,
  NoteBlockSchema,
  NoteDisplayMode,
  SurfaceRefBlockSchema,
} from '@blocksuite/affine-model';
import {
  type ToolbarModuleConfig,
  ToolbarModuleExtension,
} from '@blocksuite/affine-shared/services';
import { matchModels } from '@blocksuite/affine-shared/utils';
import { getRootBlock } from '@blocksuite/affine-widget-edgeless-toolbar';
import { Bound } from '@blocksuite/global/gfx';
import {
  EditIcon,
  InsertIntoPageIcon,
  LinkIcon,
  UngroupIcon,
} from '@blocksuite/icons/lit';
import {
  BlockFlavourIdentifier,
  type BlockStdScope,
  ConfigExtensionFactory,
} from '@blocksuite/std';
import { html } from 'lit';

import { ungroupCommand } from '../command';
import { mountGroupTitleEditor } from '../text/text';

export const groupTitleDataBinding = ConfigExtensionFactory<{
  label(): string;
  valueLabel(): string;
  open(std: BlockStdScope, group: GroupElementModel): void;
}>('group-title-data-binding');

function activateDataAction(event: KeyboardEvent, action: () => void) {
  if (event.isComposing || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) action();
}

export const groupToolbarConfig = {
  actions: [
    {
      id: 'a.insert-into-page',
      label: 'Insert into Page',
      tooltip: 'Insert into Page',
      icon: InsertIntoPageIcon(),
      when: ctx => ctx.getSurfaceModelsByType(GroupElementModel).length === 1,
      run(ctx) {
        const model = ctx.getCurrentModelByType(GroupElementModel);
        if (!model) return;

        const rootModel = ctx.store.root;
        if (!rootModel) return;

        const { id: groupId, xywh } = model;
        let lastNoteId = rootModel.children.findLast(
          note =>
            matchModels(note, [NoteBlockModel]) &&
            note.props.displayMode !== NoteDisplayMode.EdgelessOnly
        )?.id;

        if (!lastNoteId) {
          const bounds = Bound.deserialize(xywh);
          bounds.y += bounds.h;
          bounds.h = DEFAULT_NOTE_HEIGHT;

          lastNoteId = ctx.store.addBlock(
            NoteBlockSchema.model.flavour,
            { xywh: bounds.serialize() },
            rootModel.id
          );
        }

        ctx.store.addBlock(
          SurfaceRefBlockSchema.model.flavour,
          { reference: groupId, refFlavour: 'group' },
          lastNoteId
        );

        toast(ctx.host, 'Group has been inserted into doc');
      },
    },
    {
      id: 'b.rename',
      tooltip: 'Rename',
      icon: EditIcon(),
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(GroupElementModel);
        return (
          models.length === 1 &&
          !ctx.store.readonly &&
          !models[0].isLocked() &&
          !hasBoundGroupTitle(ctx.store.spaceDoc, models[0].id)
        );
      },
      run(ctx) {
        const model = ctx.getCurrentModelByType(GroupElementModel);
        if (!model) return;

        const rootBlock = getRootBlock(ctx);
        if (!rootBlock) return;

        mountGroupTitleEditor(model, rootBlock);
      },
    },
    {
      id: 'b.link-title',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(GroupElementModel);
        return (
          !ctx.store.readonly &&
          !!ctx.std.getOptional(groupTitleDataBinding.identifier) &&
          models.length === 1 &&
          !models[0].isLocked()
        );
      },
      content(ctx) {
        const binding = ctx.std.getOptional(groupTitleDataBinding.identifier);
        const group = ctx.getCurrentModelByType(GroupElementModel);
        if (!binding || !group) return null;
        const label = binding.label();
        const action = () => binding.open(ctx.std, group);
        return html`<edgeless-tool-icon-button
          .tooltip=${label}
          aria-label=${label}
          tabindex="0"
          @click=${action}
          @keydown=${(e: KeyboardEvent) => activateDataAction(e, action)}
          >${LinkIcon()}</edgeless-tool-icon-button
        >`;
      },
    },
    {
      id: 'b.edit-linked-title',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(GroupElementModel);
        return (
          !ctx.store.readonly &&
          !!ctx.std.getOptional(groupTitleDataBinding.identifier) &&
          models.length === 1 &&
          !models[0].isLocked() &&
          !!models[0].editLiveLabel
        );
      },
      content(ctx) {
        const binding = ctx.std.getOptional(groupTitleDataBinding.identifier);
        const group = ctx.getCurrentModelByType(GroupElementModel);
        if (!binding || !group) return null;
        const label = binding.valueLabel();
        const action = () => group.editLiveLabel?.();
        return html`<edgeless-tool-icon-button
          .tooltip=${label}
          aria-label=${label}
          tabindex="0"
          @click=${action}
          @keydown=${(e: KeyboardEvent) => activateDataAction(e, action)}
          >${EditIcon()}</edgeless-tool-icon-button
        >`;
      },
    },
    {
      id: 'b.ungroup',
      tooltip: 'Ungroup',
      icon: UngroupIcon(),
      run(ctx) {
        const models = ctx.getSurfaceModelsByType(GroupElementModel);
        if (!models.length) return;

        for (const model of models) {
          ctx.command.exec(ungroupCommand, { group: model });
        }
      },
    },
  ],

  when: ctx => ctx.getSurfaceModelsByType(GroupElementModel).length > 0,
} as const satisfies ToolbarModuleConfig;

export const groupToolbarExtension = ToolbarModuleExtension({
  id: BlockFlavourIdentifier('affine:surface:group'),
  config: groupToolbarConfig,
});
