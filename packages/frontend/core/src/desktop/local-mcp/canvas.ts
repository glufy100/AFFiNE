import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorElementModel,
  ConnectorMode,
  GroupElementModel,
  NoteDisplayMode,
  PointStyle,
  StrokeStyle,
} from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { Text as YText } from 'yjs';

import { type Args, type Call, McpError, pageOf, requireBlock } from './access';
import { arrange, inspectLayout, type Link, requireBox } from './layout';
import { revisionOf } from './revision';

function shapeStyle(
  args: Args<'style_canvas_element'> | Args<'add_canvas_element'>,
  oldText = '',
  oldIcon = ''
) {
  const icon = args.icon ?? oldIcon;
  const label =
    args.text ??
    (oldIcon && oldText.startsWith(oldIcon + ' ')
      ? oldText.slice(oldIcon.length + 1)
      : oldText);
  return {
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
    ...(args.text !== undefined || args.icon !== undefined
      ? { text: new YText(icon ? icon + ' ' + label : label) }
      : {}),
  };
}
function connectorStyle(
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
    throw new McpError('Use straight or orthogonal mode for waypoints.');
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

export function xywh({
  x,
  y,
  width,
  height,
}: Args<'move_canvas_element'>['bounds']) {
  return JSON.stringify([x, y, width, height]);
}

export function surfaceOf(store: Store) {
  const surface = getSurfaceBlock(store);
  if (!surface) throw new McpError('No canvas on this page.');
  return surface;
}

function canvasBlock(store: Store, id: string) {
  const block = requireBlock(store, id);
  if (
    block.flavour !== 'affine:note' &&
    block.parent?.flavour !== 'affine:surface'
  )
    throw new McpError('Choose a canvas item.');
  return block;
}

export function canvasTool(
  store: Store,
  call: Call<
    | 'layout_canvas'
    | 'update_connector'
    | 'group_canvas'
    | 'ungroup_canvas'
    | 'style_canvas_element'
    | 'align_canvas'
    | 'list_canvas'
    | 'add_canvas_element'
    | 'connect_elements'
    | 'draw_path'
    | 'move_canvas_element'
    | 'delete_canvas_element'
  >
) {
  const surface = surfaceOf(store);
  if (call.name === 'list_canvas') {
    const elements = surface.elementModels.map(el => ({
      id: el.id,
      kind: el.type,
      xywh: el.xywh,
      locked: el.isLocked(),
      text: el.yMap.get('text')?.toString(),
      shape: el.yMap.get('shapeType'),
      rotate: el.rotate,
      fill: el.yMap.get('fillColor'),
      stroke: el.yMap.get('strokeColor') ?? el.yMap.get('stroke'),
      strokeWidth: el.yMap.get('strokeWidth'),
      borderStyle: el.yMap.get('strokeStyle'),
      fontSize: el.yMap.get('fontSize'),
      icon: el.yMap.get('shapeIcon'),
      ...(el instanceof ConnectorElementModel
        ? {
            waypoints: el.waypoints,
            arrowSize: el.arrowSize,
            front: el.frontEndpointStyle,
            rear: el.rearEndpointStyle,
            mode: el.mode,
          }
        : {}),
      groupId: el.group?.id,
      children:
        el instanceof GroupElementModel
          ? el.childElements.map(c => c.id)
          : undefined,
      from: el.yMap.get('source'),
      to: el.yMap.get('target'),
    }));
    const blocks = [
      ...store.getModelsByFlavour(['affine:note']),
      ...surface.children,
    ].map(model => ({
      id: model.id,
      kind: model.flavour,
      xywh: (model.props as Record<string, unknown>).xywh,
    }));
    return {
      ...pageOf([...blocks, ...elements], call.args.offset),
      revision: revisionOf(store.spaceDoc),
    };
  }
  store.captureSync();
  try {
    if (call.name === 'layout_canvas') return layout(store, call.args);
    if (call.name === 'update_connector') {
      const element = surface.getElementById(call.args.elementId);
      if (
        !(element instanceof ConnectorElementModel) ||
        element.isLocked() ||
        !element.source.id ||
        !element.target.id
      )
        throw new McpError('Choose an unlocked, attached connector.');
      surface.updateElement(
        element.id,
        connectorStyle(call.args, element.source.id, element.target.id, element)
      );
      return { elementId: element.id };
    }
    if (call.name === 'add_canvas_element') {
      const { kind, bounds, text, fill, stroke } = call.args;
      const rect = xywh(bounds);
      if (kind === 'note') {
        if (!store.root) throw new McpError('Page unavailable.');
        const id = store.addBlock(
          'affine:note',
          { xywh: rect, displayMode: NoteDisplayMode.DocAndEdgeless },
          store.root
        );
        store.addBlock('affine:paragraph', { text: new Text(text ?? '') }, id);
        return { elementId: id };
      }
      if (kind === 'frame')
        return {
          elementId: store.addBlock(
            'affine:frame',
            { xywh: rect, title: new Text(text ?? '') },
            surface
          ),
        };
      const elementId = surface.addElement({
        type: 'shape',
        shapeType: kind,
        xywh: rect,
        ...(fill ? { filled: true, fillColor: fill } : {}),
        ...(stroke ? { strokeColor: stroke } : {}),
        ...shapeStyle(call.args),
      });
      if (call.args.icon)
        surface
          .getElementById(elementId)
          ?.yMap.set('shapeIcon', call.args.icon);
      return { elementId };
    }
    if (call.name === 'draw_path') {
      const { points, width, color } = call.args;
      return {
        elementId: surface.addElement({
          type: 'brush',
          points,
          lineWidth: width,
          color,
        }),
      };
    }
    if (call.name === 'connect_elements') {
      const { from, to } = call.args;
      if (from === to) throw new McpError('Choose two different items.');
      for (const id of [from, to]) {
        const element = surface.getElementById(id);
        if (!element) canvasBlock(store, id);
        else if (!element.connectable)
          throw new McpError('Choose a connectable shape.');
      }
      return {
        elementId: surface.addElement({
          type: 'connector',
          ...connectorStyle(call.args, from, to),
        }),
      };
    }
    if (call.name === 'group_canvas' || call.name === 'align_canvas') {
      const ids = [...new Set(call.args.elementIds)];
      if (ids.length < 2)
        throw new McpError('Select at least two different shapes.');
      const shapes = ids.map(id => {
        const el = surface.getElementById(id);
        if (!el || el.type !== 'shape' || el.isLocked() || el.group)
          throw new McpError('Select unlocked, ungrouped shapes.');
        return el;
      });
      if (call.name === 'group_canvas')
        return {
          elementId: surface.addElement({
            type: 'group',
            title: call.args.title,
            children: Object.fromEntries(ids.map(id => [id, true])),
          }),
        };
      const { edge } = call.args;
      const left = Math.min(...shapes.map(e => e.x)),
        right = Math.max(...shapes.map(e => e.x + e.w));
      const top = Math.min(...shapes.map(e => e.y)),
        bottom = Math.max(...shapes.map(e => e.y + e.h));
      store.transact(() => {
        for (const e of shapes) {
          const x =
            edge === 'left'
              ? left
              : edge === 'right'
                ? right - e.w
                : edge === 'centerX'
                  ? (left + right - e.w) / 2
                  : e.x;
          const y =
            edge === 'top'
              ? top
              : edge === 'bottom'
                ? bottom - e.h
                : edge === 'centerY'
                  ? (top + bottom - e.h) / 2
                  : e.y;
          surface.updateElement(e.id, {
            xywh: xywh({ x, y, width: e.w, height: e.h }),
          });
        }
      });
      return { aligned: ids };
    }
    const { elementId } = call.args;
    const element = surface.getElementById(elementId);
    if (element?.isLocked()) throw new McpError('Locked element.');
    if (call.name === 'ungroup_canvas') {
      if (!(element instanceof GroupElementModel) || element.group)
        throw new McpError('Choose a top-level group.');
      const children = [...element.childElements];
      if (children.some(c => c.isLocked()))
        throw new McpError('Group contains a locked element.');
      // Surface observers update membership at transaction end. Deleting a
      // group in that same transaction would also delete its former children.
      element.removeChildren(children);
      if (
        surface.getElementById(elementId) &&
        element.childElements.length === 0
      )
        surface.deleteElement(elementId);
      return { children: children.map(e => e.id) };
    }
    if (call.name === 'style_canvas_element') {
      if (element?.type !== 'shape') throw new McpError('Choose a shape.');
      const { fill, stroke, rotate } = call.args;
      surface.updateElement(elementId, {
        ...(fill ? { fillColor: fill, filled: true } : {}),
        ...(stroke ? { strokeColor: stroke } : {}),
        ...shapeStyle(
          call.args,
          element.yMap.get('text')?.toString(),
          String(element.yMap.get('shapeIcon') ?? '')
        ),
        ...(rotate !== undefined ? { rotate } : {}),
      });
      if (call.args.icon !== undefined)
        element.yMap.set('shapeIcon', call.args.icon);
      return { elementId };
    }
    if (call.name === 'delete_canvas_element') {
      if (!element || !['shape', 'brush', 'connector'].includes(element.type))
        throw new McpError('Choose a shape, brush stroke or connector.');
      surface.deleteElement(elementId);
      return { removed: elementId };
    }
    const rect = xywh(call.args.bounds);
    if (element) {
      if (!['shape', 'brush', 'text'].includes(element.type))
        throw new McpError('This element cannot be moved directly.');
      surface.updateElement(elementId, { xywh: rect });
    } else {
      const block = canvasBlock(store, elementId);
      if ((block.props as Record<string, unknown>).lockedBySelf)
        throw new McpError('Locked block.');
      store.updateBlock(block, { xywh: rect });
    }
    return { elementId, xywh: rect };
  } finally {
    store.captureSync();
  }
}

function layout(store: Store, args: Args<'layout_canvas'>) {
  const surface = surfaceOf(store);
  const shapes = surface.elementModels.filter(el => el.type === 'shape');
  if (shapes.length > 500)
    throw new McpError('Layout supports up to 500 shapes.');
  const boxes = new Map(
    shapes.map(e => [e.id, { x: e.x, y: e.y, width: e.w, height: e.h }])
  );
  const available = shapes
    .filter(e => !e.isLocked() && !e.group)
    .map(e => e.id);
  const ids = [...new Set(args.elementIds ?? available)];
  if (!ids.length || ids.some(id => !available.includes(id)))
    throw new McpError('Select unlocked, ungrouped shapes.');
  const links: Link[] = [];
  for (const e of surface.elementModels) {
    if (!(e instanceof ConnectorElementModel)) continue;
    const { source, target } = e;
    if (source.id && target.id && boxes.has(source.id) && boxes.has(target.id))
      links.push({
        from: source.id,
        to: target.id,
        start: source.position ?? [1, 0.5],
        end: target.position ?? [0, 0.5],
        via: e.waypoints ?? [],
      });
  }
  if (links.reduce((n, l) => n + l.via.length + 1, 0) > 1500)
    throw new McpError('Too many segments to check safely.');
  const next = arrange(
    boxes,
    links,
    ids,
    args.direction !== 'down',
    args.gap ?? 70
  );
  const positions = ids.map(id => ({ id, bounds: requireBox(next, id) }));
  const before = inspectLayout(boxes, links),
    after = inspectLayout(next, links);
  if (!args.preview)
    store.transact(() => {
      for (const { id, bounds } of positions)
        surface.updateElement(id, { xywh: xywh(bounds) });
    });
  return {
    positions,
    before,
    after,
    preview: !!args.preview,
    revision: revisionOf(store.spaceDoc),
  };
}
