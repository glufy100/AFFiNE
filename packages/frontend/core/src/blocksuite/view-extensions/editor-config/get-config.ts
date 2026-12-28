import { authorizeSourceEdit } from '@affine/core/blocksuite/linked-data/source';
import {
  createCustomToolbarExtension,
  createToolbarMoreMenuConfig,
} from '@affine/core/blocksuite/view-extensions/editor-config/toolbar';
import { openShapeBindingDialog } from '@affine/core/components/spreadsheet/shape-binding-dialog';
import { WorkspaceServerService } from '@affine/core/modules/cloud';
import { DocsService } from '@affine/core/modules/doc';
import { EditorService } from '@affine/core/modules/editor';
import { EditorSettingService } from '@affine/core/modules/editor-setting';
import { GuardService } from '@affine/core/modules/permissions';
import { I18n } from '@affine/i18n';
import { frameTitleDataBinding } from '@blocksuite/affine/blocks/frame';
import { todoAuthorityConfig } from '@blocksuite/affine/blocks/list';
import { ToolbarMoreMenuConfigExtension } from '@blocksuite/affine/components/toolbar';
import { connectorDataBinding } from '@blocksuite/affine/gfx/connector';
import { groupTitleDataBinding } from '@blocksuite/affine/gfx/group';
import { shapeDataBinding } from '@blocksuite/affine/gfx/shape';
import { nativeSourceAuthorityConfig } from '@blocksuite/affine/rich-text';
import { EditorSettingExtension } from '@blocksuite/affine/shared/services';
import type { ExtensionType } from '@blocksuite/store';
import type { FrameworkProvider } from '@toeverything/infra';

export function getEditorConfigExtension(
  framework: FrameworkProvider
): ExtensionType[] {
  const editorSettingService = framework.get(EditorSettingService);
  const workspaceServerService = framework.get(WorkspaceServerService);
  const baseUrl = workspaceServerService.server?.baseUrl ?? location.origin;

  const docs = framework.getOptional(DocsService);
  const guard = framework.getOptional(GuardService);
  const shared = framework.getOptional(EditorService)?.editor.isSharedMode;
  return [
    ...(docs && guard && !shared
      ? [
          frameTitleDataBinding({
            label: () => I18n['com.affine.spreadsheet.link.action'](),
            valueLabel: () => I18n['com.affine.spreadsheet.link.edit-value'](),
            open: (std, frame) =>
              openShapeBindingDialog(std.store, frame, docs, guard),
          }),
          groupTitleDataBinding({
            label: () => I18n['com.affine.spreadsheet.link.action'](),
            valueLabel: () => I18n['com.affine.spreadsheet.link.edit-value'](),
            open: (std, group) =>
              openShapeBindingDialog(std.store, group, docs, guard),
          }),
          shapeDataBinding({
            label: () => I18n['com.affine.spreadsheet.link.action'](),
            valueLabel: () => I18n['com.affine.spreadsheet.link.edit-value'](),
            open: (std, shape, field) =>
              openShapeBindingDialog(std.store, shape, docs, guard, field),
            styleReadOnlyLabel: () =>
              I18n['com.affine.spreadsheet.linked-style'](),
            styleLabel: (field, edit) =>
              I18n[
                edit
                  ? 'com.affine.spreadsheet.link.edit-value'
                  : 'com.affine.spreadsheet.link.action'
              ]() +
              ' · ' +
              I18n[
                field === 'fillColor'
                  ? 'com.affine.settings.editorSettings.edgeless.shape.fill-color'
                  : field === 'strokeColor'
                    ? 'com.affine.settings.editorSettings.edgeless.shape.border-color'
                    : 'com.affine.settings.editorSettings.edgeless.shape.border-thickness'
              ](),
          }),
          connectorDataBinding({
            label: () => I18n['com.affine.spreadsheet.link.action'](),
            valueLabel: () => I18n['com.affine.spreadsheet.link.edit-value'](),
            open: (std, connector, field) =>
              openShapeBindingDialog(std.store, connector, docs, guard, field),
            styleReadOnlyLabel: () =>
              I18n['com.affine.spreadsheet.linked-style'](),
            styleLabel: (field, edit) =>
              I18n[
                edit
                  ? 'com.affine.spreadsheet.link.edit-value'
                  : 'com.affine.spreadsheet.link.action'
              ]() +
              ' · ' +
              I18n[
                field === 'strokeWidth'
                  ? 'com.affine.settings.editorSettings.edgeless.connecter.border-thickness'
                  : 'com.affine.settings.editorSettings.edgeless.connecter.color'
              ](),
          }),
        ]
      : []),
    ...(docs && guard && !shared && docs.localDatabaseAuthorityEnabled
      ? [
          todoAuthorityConfig({
            label: () => I18n['com.affine.linked-data.ganttAuthority'](),
            releaseLabel: () =>
              I18n['com.affine.linked-data.todoAuthorityRelease'](),
            lockedLabel: () =>
              I18n['com.affine.linked-data.todoAuthorityLocked'](),
            authorize: model =>
              authorizeSourceEdit(
                { docs, guard },
                [model.store.id],
                () =>
                  !model.store.readonly &&
                  model.store.getModelById(model.id) === model
              ),
          }),
        ]
      : []),
    ...(docs && guard && !shared && docs.localDatabaseAuthorityEnabled
      ? [
          nativeSourceAuthorityConfig({
            releaseLabel: () =>
              I18n['com.affine.linked-data.nativeSourceRelease'](),
            sourceLabel: () =>
              I18n['com.affine.linked-data.nativeSourceOnly'](),
            authorize: model =>
              authorizeSourceEdit(
                { docs, guard },
                [model.store.id],
                () =>
                  !model.store.readonly &&
                  model.store.getModelById(model.id) === model
              ),
          }),
        ]
      : []),
    EditorSettingExtension({
      placementLabel: key => I18n[`com.affine.canvas-placement.${key}`](),
      diagramLabel: key => I18n[`com.affine.canvas-diagram.${key}`](),
      presentationLabel: key => I18n[`com.affine.presentation-player.${key}`](),
      setting$: editorSettingService.editorSetting.settingSignal,
      set: (k, v) => editorSettingService.editorSetting.set(k, v),
    }),
    ToolbarMoreMenuConfigExtension(createToolbarMoreMenuConfig(framework)),

    createCustomToolbarExtension(editorSettingService.editorSetting, baseUrl),
  ].flat();
}
