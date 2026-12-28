import { EdgelessCRUDIdentifier } from '@blocksuite/affine-block-surface';
import {
  packColor,
  type PickColorEvent,
} from '@blocksuite/affine-components/color-picker';
import type { LineDetailType } from '@blocksuite/affine-components/edgeless-line-styles-panel';
import {
  createTextActions,
  normalizeTextBound,
} from '@blocksuite/affine-gfx-text';
import {
  ConnectorElementModel,
  type ConnectorElementProps,
  type ConnectorLabelProps,
  ConnectorMode,
  type ConnectorStyleField,
  DEFAULT_FRONT_ENDPOINT_STYLE,
  DEFAULT_REAR_ENDPOINT_STYLE,
  DefaultTheme,
  hasBoundCanvasStyle,
  LineWidth,
  PointStyle,
  resolveColor,
  StrokeStyle,
} from '@blocksuite/affine-model';
import {
  diagramLabel,
  type ToolbarContext,
  type ToolbarGenericAction,
  type ToolbarModuleConfig,
  ToolbarModuleExtension,
} from '@blocksuite/affine-shared/services';
import { getMostCommonValue } from '@blocksuite/affine-shared/utils';
import type { MenuItem } from '@blocksuite/affine-widget-edgeless-toolbar';
import {
  getRootBlock,
  LINE_STYLE_LIST,
  renderMenu,
} from '@blocksuite/affine-widget-edgeless-toolbar';
import { Bound } from '@blocksuite/global/gfx';
import {
  AddTextIcon,
  ConnectorCIcon,
  ConnectorEIcon,
  ConnectorLIcon,
  EditIcon,
  EndPointArrowIcon,
  EndPointCircleIcon,
  EndPointDiamondIcon,
  EndPointTriangleIcon,
  FlipDirectionIcon,
  LinkIcon,
  StartPointArrowIcon,
  StartPointCircleIcon,
  StartPointDiamondIcon,
  StartPointIcon,
  StartPointTriangleIcon,
} from '@blocksuite/icons/lit';
import {
  BlockFlavourIdentifier,
  type BlockStdScope,
  ConfigExtensionFactory,
} from '@blocksuite/std';
import { html } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';

import { isConnectorWithLabel } from '../connector-manager';
import { mountConnectorLabelEditor } from '../text';

const FRONT_ENDPOINT_STYLE_LIST = [
  {
    value: PointStyle.None,
    icon: StartPointIcon(),
  },
  {
    value: PointStyle.Arrow,
    icon: StartPointArrowIcon(),
  },
  {
    value: PointStyle.Triangle,
    icon: StartPointTriangleIcon(),
  },
  {
    value: PointStyle.Circle,
    icon: StartPointCircleIcon(),
  },
  {
    value: PointStyle.Diamond,
    icon: StartPointDiamondIcon(),
  },
] as const satisfies MenuItem<PointStyle>[];

const REAR_ENDPOINT_STYLE_LIST = [
  {
    value: PointStyle.Diamond,
    icon: EndPointDiamondIcon(),
  },
  {
    value: PointStyle.Circle,
    icon: EndPointCircleIcon(),
  },
  {
    value: PointStyle.Triangle,
    icon: EndPointTriangleIcon(),
  },
  {
    value: PointStyle.Arrow,
    icon: EndPointArrowIcon(),
  },
  {
    value: PointStyle.None,
    icon: StartPointIcon(),
  },
] as const satisfies MenuItem<PointStyle>[];

const CONNECTOR_MODE_LIST = [
  {
    key: 'Curve',
    value: ConnectorMode.Curve,
    icon: ConnectorCIcon(),
  },
  {
    key: 'Elbowed',
    value: ConnectorMode.Orthogonal,
    icon: ConnectorEIcon(),
  },
  {
    key: 'Straight',
    value: ConnectorMode.Straight,
    icon: ConnectorLIcon(),
  },
] as const satisfies MenuItem<ConnectorMode>[];

// These focused controls must consume activation keys before the canvas
// keyboard dispatcher interprets Enter as editing the selected connector.
function activateRouteControl(event: KeyboardEvent) {
  if (event.isComposing || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  event.stopPropagation();
  if (!event.repeat && event.currentTarget instanceof HTMLElement)
    event.currentTarget.click();
}

export const connectorDataBinding = ConfigExtensionFactory<{
  label(): string;
  valueLabel(): string;
  open(
    std: BlockStdScope,
    connector: ConnectorElementModel,
    field?: ConnectorStyleField
  ): void;
  styleLabel(field: ConnectorStyleField, edit: boolean): string;
  styleReadOnlyLabel?(): string;
}>('connector-data-binding');

export const connectorToolbarConfig = {
  actions: [
    {
      id: 'a.stroke-color',
      content(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        if (!models.length) return null;
        const isBound = (field: ConnectorStyleField) =>
          models.some(model =>
            hasBoundCanvasStyle(ctx.store.spaceDoc, 'connector', model.id, [
              field,
            ])
          );
        const readOnlyLabel =
          ctx.std
            .getOptional(connectorDataBinding.identifier)
            ?.styleReadOnlyLabel?.() ?? 'Linked — edit source';

        const enableCustomColor = ctx.features.getFlag('enable_color_picker');
        const theme = ctx.theme.edgeless$.value;

        const field = 'stroke';
        const firstModel = models[0];
        const strokeWidth =
          getMostCommonValue(models, 'displayStrokeWidth') ?? LineWidth.Four;
        const strokeStyle =
          getMostCommonValue(models, 'strokeStyle') ?? StrokeStyle.Solid;
        const stroke =
          getMostCommonValue(
            models.map(model => ({
              stroke: resolveColor(model.displayStroke, theme),
            })),
            'stroke'
          ) ?? resolveColor(DefaultTheme.connectorColor, theme);

        const onPickColor = (e: PickColorEvent) => {
          // Recheck the raw binding even for a picker already open when a
          // link arrived. Do not commit a stale color stash through pop().
          if (isBound(field)) {
            models.forEach(model => model.discardStash(field));
            return;
          }
          switch (e.type) {
            case 'pick':
              {
                const color = e.detail.value;
                const props = packColor(field, color);
                const crud = ctx.std.get(EdgelessCRUDIdentifier);
                models.forEach(model => {
                  crud.updateElement(model.id, props);
                });
              }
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
              break;
          }
        };

        const onPickStrokeStyle = (e: CustomEvent<LineDetailType>) => {
          e.stopPropagation();

          const { type, value } = e.detail;

          if (type === 'size') {
            if (isBound('strokeWidth')) return;
            updateModelsWith(ctx, models, 'strokeWidth', value);
            return;
          }

          updateModelsWith(ctx, models, 'strokeStyle', value);
        };

        return html`
          <edgeless-color-picker-button
            class="stroke-color"
            .label="${'Stroke style'}"
            .pick=${onPickColor}
            .color=${stroke}
            .theme=${theme}
            .hollowCircle=${true}
            .originalColor=${firstModel.stroke}
            .enableCustomColor=${enableCustomColor}
            .colorReadOnly=${isBound(field)}
            .colorReadOnlyLabel=${readOnlyLabel}
          >
            <edgeless-line-styles-panel
              slot="other"
              style=${styleMap({
                display: 'flex',
                alignSelf: 'stretch',
                gap: '8px',
              })}
              @select=${onPickStrokeStyle}
              .lineSize=${strokeWidth}
              .widthReadOnly=${isBound('strokeWidth')}
              .widthReadOnlyLabel=${readOnlyLabel}
              .lineStyle=${strokeStyle}
            ></edgeless-line-styles-panel>
            <editor-toolbar-separator
              slot="separator"
              data-orientation="horizontal"
            ></editor-toolbar-separator>
          </edgeless-color-picker-button>
        `;
      },
    },
    {
      id: 'b.style',
      when: ctx => ctx.features.getFlag('enable_edgeless_scribbled_style'),
      content(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        if (!models.length) return null;

        const field = 'rough';
        const rough = getMostCommonValue(models, field) ?? false;
        const onPick = (value: boolean) => {
          updateModelsWith(ctx, models, field, value);
        };

        return renderMenu({
          label: 'Style',
          items: LINE_STYLE_LIST,
          currentValue: rough,
          onPick,
        });
      },
    },
    {
      id: 'c.endpoint-style',
      actions: [
        {
          id: 'a.start-point-style',
          content(ctx) {
            const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
            if (!models.length) return null;

            const field = 'frontEndpointStyle';
            const pointStyle =
              getMostCommonValue(models, field) ?? DEFAULT_FRONT_ENDPOINT_STYLE;
            const onPick = (value: PointStyle) => {
              updateModelsWith(ctx, models, field, value);
            };

            return renderMenu({
              label: 'Start point style',
              items: FRONT_ENDPOINT_STYLE_LIST,
              currentValue: pointStyle,
              onPick,
            });
          },
        },
        {
          id: 'b.flip-direction',
          icon: FlipDirectionIcon(),
          tooltip: 'Flip direction',
          run(ctx) {
            const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
            if (!models.length) return;

            const frontEndpointStyle =
              getMostCommonValue(models, 'frontEndpointStyle') ??
              DEFAULT_FRONT_ENDPOINT_STYLE;
            const rearEndpointStyle =
              getMostCommonValue(models, 'rearEndpointStyle') ??
              DEFAULT_REAR_ENDPOINT_STYLE;

            if (frontEndpointStyle === rearEndpointStyle) return;

            for (const model of models) {
              ctx.std.get(EdgelessCRUDIdentifier).updateElement(model.id, {
                frontEndpointStyle: rearEndpointStyle,
                rearEndpointStyle: frontEndpointStyle,
              });
            }
          },
        },
        {
          id: 'c.end-point-style',
          content(ctx) {
            const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
            if (!models.length) return null;

            const field = 'rearEndpointStyle';
            const pointStyle =
              getMostCommonValue(models, field) ?? DEFAULT_REAR_ENDPOINT_STYLE;
            const onPick = (value: PointStyle) => {
              updateModelsWith(ctx, models, field, value);
            };

            return renderMenu({
              label: 'End point style',
              items: REAR_ENDPOINT_STYLE_LIST,
              currentValue: pointStyle,
              onPick,
            });
          },
        },
        {
          id: 'd.connector-shape',
          content(ctx) {
            const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
            if (!models.length) return null;

            const field = 'mode';
            const mode =
              getMostCommonValue(models, field) ?? ConnectorMode.Orthogonal;
            const onPick = (value: ConnectorMode) => {
              updateModelsWith(ctx, models, field, value);
            };

            return renderMenu({
              label: 'Shape',
              tooltip: 'Connector shape',
              items: CONNECTOR_MODE_LIST,
              currentValue: mode,
              onPick,
            });
          },
        },
      ],
    },
    {
      id: 'd.route-options',
      content(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        if (!models.length) return null;
        const radius = getMostCommonValue(models, 'cornerRadius') ?? 0;
        const dot = getMostCommonValue(models, 'dotted') ?? false;
        const jump = getMostCommonValue(models, 'jumpRadius') ?? 0;
        const cornerRadiusLabel = diagramLabel(ctx.std, 'cornerRadius');
        const crossingsLabel = diagramLabel(ctx.std, 'bridgeCrossings');
        const dottedLabel = diagramLabel(ctx.std, 'dottedLine');
        const resetLabel = diagramLabel(ctx.std, 'resetRoute');
        return html`
          ${
            models.every(m => m.mode === ConnectorMode.Orthogonal)
              ? html`
                  <label
                    title=${cornerRadiusLabel}
                    style="display:flex;align-items:center;gap:4px"
                  >
                    <span>R</span>
                    <input
                      aria-label=${cornerRadiusLabel}
                      type="number"
                      min="0"
                      max="128"
                      .value=${String(radius)}
                      style="width:48px"
                      @change=${(e: Event) => {
                        const value = (e.target as HTMLInputElement)
                          .valueAsNumber;
                        if (Number.isFinite(value))
                          updateModelsWith(
                            ctx,
                            models,
                            'cornerRadius',
                            Math.max(0, Math.min(128, value))
                          );
                      }}
                    />
                  </label>
                `
              : null
          }
          <editor-icon-button
            .active=${jump > 0}
            .tooltip=${crossingsLabel}
            aria-label=${crossingsLabel}
            aria-pressed=${String(jump > 0)}
            @keydown=${activateRouteControl}
            @click=${() => updateModelsWith(ctx, models, 'jumpRadius', jump ? 0 : 8)}
            >⌒</editor-icon-button
          >
          <editor-icon-button
            .active=${dot}
            .tooltip=${dottedLabel}
            aria-label=${dottedLabel}
            aria-pressed=${String(dot)}
            @keydown=${activateRouteControl}
            @click=${() => updateModelsWith(ctx, models, 'dotted', !dot)}
            >···</editor-icon-button
          >
          ${models.some(m => m.waypoints?.length) ? html`<editor-icon-button .tooltip=${resetLabel} aria-label=${resetLabel} @keydown=${activateRouteControl} @click=${() => updateModelsWith(ctx, models, 'waypoints', [])}>↺</editor-icon-button>` : null}
        `;
      },
    },
    {
      id: 'g.text',
      tooltip: 'Add text',
      icon: AddTextIcon(),
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        return (
          models.length === 1 &&
          models[0].liveLabel === undefined &&
          !models[0].text
        );
      },
      run(ctx) {
        const model = ctx.getCurrentModelByType(ConnectorElementModel);
        if (!model) return;

        const rootModel = ctx.store.root;
        if (!rootModel) return;

        const rootBlock = getRootBlock(ctx);
        if (!rootBlock) return;

        mountConnectorLabelEditor(model, rootBlock);
      },
    },
    {
      id: 'g.link-data',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        return (
          !ctx.std.store.readonly &&
          !!ctx.std.getOptional(connectorDataBinding.identifier) &&
          models.length === 1 &&
          !models[0].isLocked()
        );
      },
      content(ctx) {
        const binding = ctx.std.getOptional(connectorDataBinding.identifier);
        const model = ctx.getCurrentModelByType(ConnectorElementModel);
        if (!binding || !model) return null;
        return html`<edgeless-tool-icon-button
          .tooltip=${binding.label()}
          aria-label=${binding.label()}
          tabindex="0"
          @keydown=${activateRouteControl}
          @click=${() => binding.open(ctx.std, model)}
        >
          ${LinkIcon()}
        </edgeless-tool-icon-button>`;
      },
    },
    {
      id: 'g.edit-linked-value',
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        return (
          !ctx.std.store.readonly &&
          !!ctx.std.getOptional(connectorDataBinding.identifier) &&
          models.length === 1 &&
          !models[0].isLocked() &&
          !!models[0].editLiveLabel
        );
      },
      content(ctx) {
        const binding = ctx.std.getOptional(connectorDataBinding.identifier);
        const model = ctx.getCurrentModelByType(ConnectorElementModel);
        if (!binding || !model) return null;
        return html`<edgeless-tool-icon-button
          .tooltip=${binding.valueLabel()}
          aria-label=${binding.valueLabel()}
          tabindex="0"
          @keydown=${activateRouteControl}
          @click=${() => model.editLiveLabel?.()}
        >
          ${EditIcon()}
        </edgeless-tool-icon-button>`;
      },
    },
    ...(['strokeWidth', 'stroke'] as const).flatMap(field => [
      {
        id: 'g.link-style-' + field,
        when(ctx: ToolbarContext) {
          const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
          return (
            !ctx.store.readonly &&
            !!ctx.std.getOptional(connectorDataBinding.identifier) &&
            models.length === 1 &&
            !models[0].isLocked()
          );
        },
        content(ctx: ToolbarContext) {
          const binding = ctx.std.getOptional(connectorDataBinding.identifier);
          const model = ctx.getCurrentModelByType(ConnectorElementModel);
          if (!binding || !model) return null;
          const label = binding.styleLabel(field, false);
          return html`<edgeless-tool-icon-button
            .tooltip=${label}
            aria-label=${label}
            tabindex="0"
            @keydown=${activateRouteControl}
            @click=${() => binding.open(ctx.std, model, field)}
          >
            ${LinkIcon()}
          </edgeless-tool-icon-button>`;
        },
      },
      {
        id: 'g.edit-style-' + field,
        when(ctx: ToolbarContext) {
          const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
          return (
            !ctx.store.readonly &&
            !!ctx.std.getOptional(connectorDataBinding.identifier) &&
            models.length === 1 &&
            !models[0].isLocked() &&
            !!(field === 'strokeWidth'
              ? models[0].editLiveStrokeWidth
              : models[0].editLiveStroke)
          );
        },
        content(ctx: ToolbarContext) {
          const binding = ctx.std.getOptional(connectorDataBinding.identifier);
          const model = ctx.getCurrentModelByType(ConnectorElementModel);
          if (!binding || !model) return null;
          const label = binding.styleLabel(field, true);
          return html`<edgeless-tool-icon-button
            .tooltip=${label}
            aria-label=${label}
            tabindex="0"
            @keydown=${activateRouteControl}
            @click=${() => (field === 'strokeWidth' ? model.editLiveStrokeWidth : model.editLiveStroke)?.()}
          >
            ${EditIcon()}
          </edgeless-tool-icon-button>`;
        },
      },
    ]),
    // id: `g.text`
    ...createTextActions(
      ConnectorElementModel,
      'connector',
      (ctx, model, props) => {
        if (!isConnectorWithLabel(model)) return;

        const labelStyle = { ...model.labelStyle, ...props };

        // Never normalize persisted geometry from a projected source value.
        // Text alignment and all linked-label styles need only style updates.
        if (model.liveLabel !== undefined || props['textAlign']) {
          ctx.std
            .get(EdgelessCRUDIdentifier)
            .updateElement(model.id, { labelStyle });
          return;
        }

        const { fontFamily, fontStyle, fontSize, fontWeight } = labelStyle;
        const {
          text,
          labelXYWH,
          labelConstraints: { hasMaxWidth, maxWidth },
        } = model;
        const prevBounds = Bound.fromXYWH(labelXYWH || [0, 0, 16, 16]);
        const center = prevBounds.center;
        const bounds = normalizeTextBound(
          {
            yText: text!,
            fontFamily,
            fontStyle,
            fontSize,
            fontWeight,
            hasMaxWidth,
            maxWidth,
          },
          prevBounds
        );
        bounds.center = center;

        ctx.std.get(EdgelessCRUDIdentifier).updateElement(model.id, {
          labelStyle,
          labelXYWH: bounds.toXYWH(),
        });
      },
      model => model.labelStyle,
      (model, type, _) => model[type]('labelStyle')
    ).map<ToolbarGenericAction>(action => ({
      ...action,
      id: `g.text-${action.id}`,
      when(ctx) {
        const models = ctx.getSurfaceModelsByType(ConnectorElementModel);
        return models.length > 0 && models.every(model => model.hasLabel());
      },
    })),
  ],

  when: ctx => ctx.getSurfaceModelsByType(ConnectorElementModel).length > 0,
} as const satisfies ToolbarModuleConfig;

function updateModelsWith<
  T extends keyof Omit<ConnectorElementProps, keyof ConnectorLabelProps>,
>(
  ctx: ToolbarContext,
  models: ConnectorElementModel[],
  field: T,
  value: ConnectorElementProps[T]
) {
  ctx.store.captureSync();

  for (const model of models) {
    ctx.std
      .get(EdgelessCRUDIdentifier)
      .updateElement(model.id, { [field]: value });
  }
}

export const connectorToolbarExtension = ToolbarModuleExtension({
  id: BlockFlavourIdentifier('affine:surface:connector'),
  config: connectorToolbarConfig,
});
