import { EdgelessCRUDIdentifier } from '@blocksuite/affine-block-surface';
import {
  packColor,
  type PickColorEvent,
} from '@blocksuite/affine-components/color-picker';
import type { LineDetailType } from '@blocksuite/affine-components/edgeless-line-styles-panel';
import { createTextActions } from '@blocksuite/affine-gfx-text';
import {
  type Color,
  DefaultTheme,
  FontFamily,
  getShapeName,
  getShapeRadius,
  getShapeType,
  hasBoundCanvasStyle,
  isTransparent,
  LineWidth,
  MindmapElementModel,
  type Palette,
  resolveColor,
  ShapeElementModel,
  type ShapeName,
  ShapeStyle,
  type ShapeStyleField,
  ShapeType,
  StrokeStyle,
} from '@blocksuite/affine-model';
import {
  type ToolbarContext,
  type ToolbarGenericAction,
  type ToolbarModuleConfig,
  ToolbarModuleExtension,
} from '@blocksuite/affine-shared/services';
import { getMostCommonValue } from '@blocksuite/affine-shared/utils';
import {
  getRootBlock,
  LINE_STYLE_LIST,
  renderMenu,
} from '@blocksuite/affine-widget-edgeless-toolbar';
import { Bound } from '@blocksuite/global/gfx';
import {
  AddTextIcon,
  EditIcon,
  LinkIcon,
  ShapeIcon,
} from '@blocksuite/icons/lit';
import {
  BlockFlavourIdentifier,
  type BlockStdScope,
  ConfigExtensionFactory,
} from '@blocksuite/std';
import { html } from 'lit';
import isEqual from 'lodash-es/isEqual';

import { normalizeShapeBound } from '../element-renderer';
import type { ShapeToolOption } from '../shape-tool';
import { mountShapeTextEditor } from '../text/edgeless-shape-text-editor';
import { ShapeComponentConfig } from './shape-menu-config';

// Host applications can provide an authorized data-binding editor without
// coupling BlockSuite shapes to a particular spreadsheet or workspace.
export const shapeDataBinding = ConfigExtensionFactory<{
  label(): string;
  valueLabel(): string;
  open(
    std: BlockStdScope,
    shape: ShapeElementModel,
    field?: ShapeStyleField
  ): void;
  styleLabel(field: ShapeStyleField, edit: boolean): string;
  styleReadOnlyLabel?(): string;
}>('shape-data-binding');

function activateDataAction(event: KeyboardEvent, action: () => void) {
  if (event.isComposing || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat) action();
}

function shapeStyleEditor(model: ShapeElementModel, field: ShapeStyleField) {
  switch (field) {
    case 'fillColor':
      return model.editLiveFillColor;
    case 'strokeColor':
      return model.editLiveStrokeColor;
    case 'strokeWidth':
      return model.editLiveStrokeWidth;
  }
}

export const shapeToolbarConfig = {
  actions: [
    {
      id: 'c.switch-type',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        return models.length > 0 && models.every(model => !hasGrouped(model));
      },
      content(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        if (!models.length) return null;

        const shapeStyle = ctx.features.getFlag(
          'enable_edgeless_scribbled_style'
        )
          ? (getMostCommonValue(models, 'shapeStyle') ?? ShapeStyle.General)
          : ShapeStyle.General;

        const shapeName =
          getMostCommonValue<ShapeToolOption, 'shapeName'>(
            models.map(model => ({
              shapeName: getShapeName(model.shapeType, model.radius),
            })),
            'shapeName'
          ) ?? ShapeType.Rect;

        const onPick = (shapeName: ShapeName) => {
          const shapeType = getShapeType(shapeName);
          const radius = getShapeRadius(shapeName);

          ctx.std.store.captureSync();

          for (const model of models) {
            ctx.std
              .get(EdgelessCRUDIdentifier)
              .updateElement(model.id, { shapeType, radius });
          }
        };

        return renderMenu({
          icon: ShapeIcon(),
          label: 'Switch shape type',
          items: ShapeComponentConfig.map(item => ({
            key: item.tooltip,
            value: item.name,
            icon:
              shapeStyle === ShapeStyle.General
                ? item.generalIcon
                : item.scribbledIcon,
            disabled: item.disabled,
          })),
          currentValue: shapeName,
          onPick,
        });
      },
    },
    {
      id: 'd.style',
      when: ctx => ctx.features.getFlag('enable_edgeless_scribbled_style'),
      content(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        if (!models.length) return null;

        const field = 'shapeStyle';
        const shapeStyle =
          getMostCommonValue(models, field) ?? ShapeStyle.General;
        const onPick = (value: boolean) => {
          const shapeStyle = value ? ShapeStyle.Scribbled : ShapeStyle.General;
          const fontFamily = value ? FontFamily.Kalam : FontFamily.Inter;

          for (const model of models) {
            ctx.std
              .get(EdgelessCRUDIdentifier)
              .updateElement(model.id, { shapeStyle, fontFamily });
          }
        };

        return renderMenu({
          label: 'Style',
          items: LINE_STYLE_LIST,
          currentValue: shapeStyle === ShapeStyle.Scribbled,
          onPick,
        });
      },
    },
    {
      id: 'e.color',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        return models.length > 0 && models.every(model => !hasGrouped(model));
      },
      content(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        if (!models.length) return null;

        const isBound = (field: ShapeStyleField) =>
          models.some(model =>
            hasBoundCanvasStyle(ctx.store.spaceDoc, 'shape', model.id, [field])
          );
        const readOnlyLabel =
          ctx.std
            .getOptional(shapeDataBinding.identifier)
            ?.styleReadOnlyLabel?.() ?? 'Linked — edit source';
        const enableCustomColor = ctx.features.getFlag('enable_color_picker');
        const theme = ctx.theme.edgeless$.value;

        const firstModel = models[0];
        const originalFillColor = firstModel.fillColor;
        const originalStrokeColor = firstModel.strokeColor;

        const mapped = models.map(model => ({
          fillColor: model.displayFilled
            ? resolveColor(model.displayFillColor, theme)
            : DefaultTheme.transparent,
          strokeColor: resolveColor(model.displayStrokeColor, theme),
          strokeWidth: model.displayStrokeWidth,
          strokeStyle: model.strokeStyle,
        }));
        const fillColor =
          getMostCommonValue(mapped, 'fillColor') ??
          resolveColor(DefaultTheme.shapeFillColor, theme);
        const strokeColor =
          getMostCommonValue(mapped, 'strokeColor') ??
          resolveColor(DefaultTheme.shapeStrokeColor, theme);
        const strokeWidth =
          getMostCommonValue(mapped, 'strokeWidth') ?? LineWidth.Four;
        const strokeStyle =
          getMostCommonValue(mapped, 'strokeStyle') ?? StrokeStyle.Solid;

        const pickColorWrapper =
          (field: ShapeStyleField, pickCallback: (palette: Palette) => void) =>
          (e: CustomEvent<PickColorEvent>) => {
            e.stopPropagation();
            if (isBound(field)) {
              models.forEach(model => model.discardStash(field));
              return;
            }

            switch (e.detail.type) {
              case 'pick':
                pickCallback(e.detail.detail);
                break;
              case 'start':
                ctx.store.captureSync();
                models.forEach(model => {
                  model.stash(field);
                });
                break;
              case 'end':
                ctx.store.transact(() => {
                  models.forEach(model => {
                    model.pop(field);
                  });
                });
            }
          };

        const onPickFillColor = pickColorWrapper('fillColor', palette => {
          const value = palette.value;
          const filled = isTransparent(value);
          const props = packColor('fillColor', value);
          const crud = ctx.std.get(EdgelessCRUDIdentifier);
          models.forEach(model => {
            if (filled && !model.filled) {
              const color = getTextColor(value, filled);
              Object.assign(props, { filled, color });
            }
            crud.updateElement(model.id, props);
          });
        });

        const onPickStrokeColor = pickColorWrapper('strokeColor', palette => {
          const value = palette.value;
          const props = packColor('strokeColor', value);
          const crud = ctx.std.get(EdgelessCRUDIdentifier);
          models.forEach(model => {
            crud.updateElement(model.id, props);
          });
        });

        const onPickStrokeStyle = (e: CustomEvent<LineDetailType>) => {
          e.stopPropagation();

          const { type, value } = e.detail;

          if (type === 'size') {
            if (isBound('strokeWidth')) return;
            const strokeWidth = value;
            for (const model of models) {
              ctx.std
                .get(EdgelessCRUDIdentifier)
                .updateElement(model.id, { strokeWidth });
            }
            return;
          }

          const strokeStyle = value;
          for (const model of models) {
            ctx.std
              .get(EdgelessCRUDIdentifier)
              .updateElement(model.id, { strokeStyle });
          }
        };

        return html`
          <edgeless-shape-color-picker
            @pickFillColor=${onPickFillColor}
            @pickStrokeColor=${onPickStrokeColor}
            @pickStrokeStyle=${onPickStrokeStyle}
            .payload=${{
              fillColor,
              strokeColor,
              strokeWidth,
              strokeStyle,
              originalFillColor,
              originalStrokeColor,
              theme,
              enableCustomColor,
              fillReadOnly: isBound('fillColor'),
              strokeReadOnly: isBound('strokeColor'),
              widthReadOnly: isBound('strokeWidth'),
              readOnlyLabel,
            }}
          >
          </edgeless-shape-color-picker>
        `;
      },
    },
    {
      id: 'f.text',
      tooltip: 'Add text',
      icon: AddTextIcon(),
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        return models.length === 1 && !hasGrouped(models[0]) && !models[0].text;
      },
      run(ctx) {
        const model = ctx.getCurrentModelByType(ShapeElementModel);
        if (!model) return;

        const rootBlock = getRootBlock(ctx);
        if (!rootBlock) return;

        mountShapeTextEditor(model, rootBlock);
      },
    },
    {
      id: 'f.link-data',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        return (
          !ctx.std.store.readonly &&
          !!ctx.std.getOptional(shapeDataBinding.identifier) &&
          models.length === 1 &&
          !models[0].isLocked()
        );
      },
      content(ctx) {
        const binding = ctx.std.getOptional(shapeDataBinding.identifier);
        const model = ctx.getCurrentModelByType(ShapeElementModel);
        if (!binding || !model) return null;
        return html`<edgeless-tool-icon-button
          .tooltip=${binding.label()}
          aria-label=${binding.label()}
          tabindex="0"
          @click=${() => binding.open(ctx.std, model)}
          @keydown=${(event: KeyboardEvent) =>
            activateDataAction(event, () => binding.open(ctx.std, model))}
        >
          ${LinkIcon()}
        </edgeless-tool-icon-button>`;
      },
    },
    {
      id: 'f.edit-linked-value',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        return (
          !ctx.std.store.readonly &&
          !!ctx.std.getOptional(shapeDataBinding.identifier) &&
          models.length === 1 &&
          !models[0].isLocked() &&
          !!models[0].editLiveLabel
        );
      },
      content(ctx) {
        const binding = ctx.std.getOptional(shapeDataBinding.identifier);
        const model = ctx.getCurrentModelByType(ShapeElementModel);
        if (!binding || !model) return null;
        return html`<edgeless-tool-icon-button
          .tooltip=${binding.valueLabel()}
          aria-label=${binding.valueLabel()}
          tabindex="0"
          @click=${() => model.editLiveLabel?.()}
          @keydown=${(event: KeyboardEvent) =>
            activateDataAction(event, () => model.editLiveLabel?.())}
        >
          ${EditIcon()}
        </edgeless-tool-icon-button>`;
      },
    },
    ...(['fillColor', 'strokeColor', 'strokeWidth'] as const).flatMap(field => [
      {
        id: 'f.link-style-' + field,
        when(ctx: ToolbarContext) {
          const models = ctx.getSurfaceModelsByType(ShapeElementModel);
          return (
            !ctx.store.readonly &&
            !!ctx.std.getOptional(shapeDataBinding.identifier) &&
            models.length === 1 &&
            !models[0].isLocked()
          );
        },
        content(ctx: ToolbarContext) {
          const binding = ctx.std.getOptional(shapeDataBinding.identifier);
          const model = ctx.getCurrentModelByType(ShapeElementModel);
          if (!binding || !model) return null;
          const label = binding.styleLabel(field, false);
          const action = () => binding.open(ctx.std, model, field);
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
        id: 'f.edit-style-' + field,
        when(ctx: ToolbarContext) {
          const models = ctx.getSurfaceModelsByType(ShapeElementModel);
          return (
            !ctx.store.readonly &&
            !!ctx.std.getOptional(shapeDataBinding.identifier) &&
            models.length === 1 &&
            !models[0].isLocked() &&
            !!shapeStyleEditor(models[0], field)
          );
        },
        content(ctx: ToolbarContext) {
          const binding = ctx.std.getOptional(shapeDataBinding.identifier);
          const model = ctx.getCurrentModelByType(ShapeElementModel);
          if (!binding || !model) return null;
          const label = binding.styleLabel(field, true);
          const action = () => shapeStyleEditor(model, field)?.();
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
    ]),
    // id: `g.text`
    ...createTextActions(ShapeElementModel, 'shape', (ctx, model, props) => {
      // No need to adjust element bounds
      if (props['textAlign']) {
        ctx.std.get(EdgelessCRUDIdentifier).updateElement(model.id, props);
        return;
      }

      const xywh = normalizeShapeBound(
        model,
        Bound.fromXYWH(model.deserializedXYWH)
      ).serialize();

      ctx.std
        .get(EdgelessCRUDIdentifier)
        .updateElement(model.id, { ...props, xywh });
    }).map<ToolbarGenericAction>(action => ({
      ...action,
      id: `g.text-${action.id}`,
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ShapeElementModel);
        return (
          models.length > 0 &&
          models.every(model => !hasGrouped(model) && model.text)
        );
      },
    })),
  ],

  when: ctx => ctx.getSurfaceModelsByType(ShapeElementModel).length > 0,
} as const satisfies ToolbarModuleConfig;

// When the shape is filled with black color, the text color should be white.
// When the shape is transparent, the text color should be set according to the theme.
// Otherwise, the text color should be black.
function getTextColor(fillColor: Color, isNotTransparent = false) {
  if (isNotTransparent) {
    if (isEqual(fillColor, DefaultTheme.black)) {
      return DefaultTheme.white;
    } else if (isEqual(fillColor, DefaultTheme.white)) {
      return DefaultTheme.black;
    } else if (isEqual(fillColor, DefaultTheme.pureBlack)) {
      return DefaultTheme.pureWhite;
    } else if (isEqual(fillColor, DefaultTheme.pureWhite)) {
      return DefaultTheme.pureBlack;
    }
  }

  // aka `DefaultTheme.pureBlack`
  return DefaultTheme.shapeTextColor;
}

export function hasGrouped(model: ShapeElementModel) {
  return model.group instanceof MindmapElementModel;
}

export const shapeToolbarExtension = ToolbarModuleExtension({
  id: BlockFlavourIdentifier('affine:surface:shape'),
  config: shapeToolbarConfig,
});
