import {
  type ConnectorElementModel,
  ConnectorLabelOffsetAnchor,
  ConnectorMode,
  findShapePreset,
  PointStyle,
  StrokeStyle,
} from '@blocksuite/affine/model';
import { Text as YText } from 'yjs';

import { type Args, McpError } from './access';

// Translate validated MCP arguments into native model props. Keep this
// deterministic mapping independent from store access, layout and mutation so
// the same defaults and validation apply to individual and batch operations.
export function shapeStyle(
  args: Pick<
    Args<'style_canvas_element'>,
    | 'text'
    | 'icon'
    | 'borderWidth'
    | 'borderStyle'
    | 'fontSize'
    | 'preset'
    | 'fill'
    | 'stroke'
  >,
  oldText = '',
  oldIcon = ''
) {
  const preset = args.preset ? findShapePreset(args.preset) : undefined;
  if (args.preset && !preset)
    throw new McpError('Unknown shape preset.', 'INVALID_PRESET');
  const icon = args.icon ?? preset?.glyph ?? oldIcon;
  const label =
    args.text ??
    ((oldIcon && oldText.startsWith(oldIcon + ' ')
      ? oldText.slice(oldIcon.length + 1)
      : oldText) ||
      preset?.label ||
      '');
  return {
    ...(preset
      ? {
          shapeType: preset.shape,
          radius: preset.radius,
          filled: true,
          fillColor: args.fill ?? preset.fill,
          strokeColor: args.stroke ?? preset.stroke,
        }
      : {}),
    ...(args.fontSize !== undefined ? { fontSize: args.fontSize } : {}),
    ...(args.borderWidth !== undefined
      ? { strokeWidth: args.borderWidth }
      : {}),
    ...(args.borderStyle
      ? {
          strokeStyle: {
            dash: StrokeStyle.Dash,
            solid: StrokeStyle.Solid,
            none: StrokeStyle.None,
          }[args.borderStyle],
        }
      : {}),
    ...(args.text !== undefined ||
    args.icon !== undefined ||
    preset !== undefined
      ? { text: new YText(icon ? icon + ' ' + label : label) }
      : {}),
  };
}
export function connectorStyle(
  args: Args<'connect_elements'> | Args<'update_connector'>,
  from: string,
  to: string,
  old?: ConnectorElementModel
) {
  const modes = {
    straight: ConnectorMode.Straight,
    orthogonal: ConnectorMode.Orthogonal,
    curve: ConnectorMode.Curve,
  };
  const mode = args.mode
    ? modes[args.mode]
    : (old?.mode ?? ConnectorMode.Orthogonal);
  const waypoints = args.waypoints ?? old?.waypoints ?? [];
  if (mode === ConnectorMode.Curve && waypoints.length)
    throw new McpError(
      'Use straight or orthogonal mode for waypoints.',
      'INVALID_ROUTE'
    );
  const label = args.label;
  const arrows = args.arrows;
  const points = arrows
    ? {
        frontEndpointStyle:
          arrows === 'both' || arrows === 'start'
            ? PointStyle.Arrow
            : PointStyle.None,
        rearEndpointStyle:
          arrows === 'both' || arrows === 'end'
            ? PointStyle.Arrow
            : PointStyle.None,
      }
    : {};
  return {
    mode,
    waypoints,
    ...points,
    ...(args.jumpRadius !== undefined ? { jumpRadius: args.jumpRadius } : {}),
    ...(args.cornerRadius !== undefined
      ? { cornerRadius: args.cornerRadius }
      : {}),
    ...(args.lineStyle
      ? {
          dotted: args.lineStyle === 'dot',
          strokeStyle:
            args.lineStyle === 'dash' ? StrokeStyle.Dash : StrokeStyle.Solid,
        }
      : {}),
    ...(args.startStyle
      ? { frontEndpointStyle: args.startStyle as PointStyle }
      : {}),
    ...(args.endStyle
      ? { rearEndpointStyle: args.endStyle as PointStyle }
      : {}),
    ...(args.labelDistance !== undefined
      ? {
          labelOffset: {
            distance: args.labelDistance,
            anchor:
              old?.labelOffset?.anchor ?? ConnectorLabelOffsetAnchor.Center,
          },
        }
      : {}),
    source: {
      id: from,
      position: args.fromAnchor ?? old?.source.position ?? [1, 0.5],
    },
    target: {
      id: to,
      position: args.toAnchor ?? old?.target.position ?? [0, 0.5],
    },
    ...(label !== undefined
      ? {
          text: new YText(label),
          labelDisplay: !!label,
          labelXYWH: [
            0,
            0,
            Math.min(280, Math.max(32, label.length * 9 + 12)),
            24,
          ] as [number, number, number, number],
        }
      : {}),
    ...(args.stroke ? { stroke: args.stroke } : {}),
    ...(args.width ? { strokeWidth: args.width } : {}),
    ...(args.arrowSize ? { arrowSize: args.arrowSize } : {}),
  };
}
