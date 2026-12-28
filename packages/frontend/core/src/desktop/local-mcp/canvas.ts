import {
  canvasLabelBindings,
  connectorStyleBindingKey,
  connectorStyleBindings,
  type ConnectorStyleField,
  shapeStyleBindingKey,
  shapeStyleBindings,
} from '@affine/core/components/spreadsheet/live-values';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { ConnectorPathGenerator } from '@blocksuite/affine/gfx/connector';
import {
  ConnectorElementModel,
  ConnectorMode,
  findShapePreset,
  FrameBlockModel,
  GroupElementModel,
  hasBoundCanvasStyle,
  hasCanvasBinding,
  NoteDisplayMode,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { getBoundWithRotation } from '@blocksuite/global/gfx';
import { Text as YText } from 'yjs';

import {
  type Args,
  type Call,
  McpError,
  pageOf,
  previewOnly,
  requireBlock,
} from './access';
import { connectorStyle, shapeStyle } from './canvas-style';
import {
  alignBoxes,
  arrange,
  type Box,
  distributeBoxes,
  inspectLayout,
  type Link,
  requireBox,
  resolveOverlaps,
  routeLinks,
} from './layout';
import { revisionOf } from './revision';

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

function labelBindings(store: Store) {
  return store.spaceDoc.share.has(spreadsheetKey)
    ? canvasLabelBindings(spreadsheetMap(store.spaceDoc))
    : undefined;
}

function hasBoundLabel(store: Store, id: string) {
  if (!store.spaceDoc.share.has(spreadsheetKey)) return false;
  const map = spreadsheetMap(store.spaceDoc);
  // Even malformed or over-limit metadata must be explicitly unlinked
  // before deleting the element; never create a dangling authority owner.
  return (
    map.has('shape-label:' + id) ||
    map.has('connector-label:' + id) ||
    map.has('group-label:' + id) ||
    map.has('frame-label:' + id)
  );
}
function requireUnboundLabel(store: Store, id: string) {
  if (hasBoundLabel(store, id))
    throw new McpError(
      'Use change_cell_representation for live values; release authority and unlink the label before deletion.',
      'IN_USE',
      { elementId: id }
    );
}

function hasBoundProperty(
  store: Store,
  id: string,
  field: ConnectorStyleField
) {
  return (
    store.spaceDoc.share.has(spreadsheetKey) &&
    spreadsheetMap(store.spaceDoc).has(connectorStyleBindingKey(id, field))
  );
}
function requireUnboundProperties(
  store: Store,
  id: string,
  props?: { width?: number; stroke?: string }
) {
  if (
    ((!props || props.width !== undefined) &&
      hasBoundProperty(store, id, 'strokeWidth')) ||
    ((!props || props.stroke !== undefined) &&
      hasBoundProperty(store, id, 'stroke'))
  )
    throw new McpError(
      'Use change_cell_representation for bound connector styles; release authority and unlink before deletion.',
      'IN_USE',
      { elementId: id }
    );
}

function requireUnboundShapeStyle(store: Store, id: string, props: object) {
  if (hasBoundCanvasStyle(store.spaceDoc, 'shape', id, Object.keys(props)))
    throw new McpError(
      'Use change_cell_representation for bound shape styles.',
      'IN_USE',
      { elementId: id }
    );
  if ('text' in props) requireUnboundLabel(store, id);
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
    | 'batch_canvas'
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
    const bindings = labelBindings(store);
    const styleBindings = store.spaceDoc.share.has(spreadsheetKey)
      ? connectorStyleBindings(spreadsheetMap(store.spaceDoc))
      : undefined;
    const shapeStyles = store.spaceDoc.share.has(spreadsheetKey)
      ? shapeStyleBindings(spreadsheetMap(store.spaceDoc))
      : undefined;
    const elements = surface.elementModels.map(el => ({
      id: el.id,
      elementId: el.id,
      kind: el.type,
      xywh: el.xywh,
      locked: el.isLocked(),
      lockedBySelf: el.lockedBySelf,
      hidden: el.hidden,
      title: el instanceof GroupElementModel ? el.title.toString() : undefined,
      displayTitle:
        el instanceof GroupElementModel ? el.displayTitle : undefined,
      text: el.yMap.get('text')?.toString(),
      liveLabel:
        el instanceof ShapeElementModel ||
        el instanceof ConnectorElementModel ||
        el instanceof GroupElementModel
          ? el.liveLabel
          : undefined,
      labelBinding:
        bindings?.get(el.id)?.kind === el.type
          ? bindings.get(el.id)
          : undefined,
      shape: el.yMap.get('shapeType'),
      rotate: el.rotate,
      fill: el.yMap.get('fillColor'),
      stroke: el.yMap.get('strokeColor') ?? el.yMap.get('stroke'),
      strokeWidth: el.yMap.get('strokeWidth'),
      borderStyle: el.yMap.get('strokeStyle'),
      fontSize: el.yMap.get('fontSize'),
      inkStyle: el.yMap.get('inkStyle'),
      icon: el.yMap.get('shapeIcon'),
      ...(el instanceof ConnectorElementModel
        ? {
            styleBindings:
              styleBindings &&
              (['strokeWidth', 'stroke'] as const)
                .map(field =>
                  styleBindings.get(connectorStyleBindingKey(el.id, field))
                )
                .filter(Boolean),
            displayStrokeWidth: el.displayStrokeWidth,
            displayStroke: el.displayStroke,
            waypoints: el.waypoints,
            arrowSize: el.arrowSize,
            cornerRadius: el.cornerRadius ?? 0,
            jumpRadius: el.jumpRadius ?? 0,
            dotted: el.dotted ?? false,
            labelDistance: el.labelOffset.distance,
            front: el.frontEndpointStyle,
            rear: el.rearEndpointStyle,
            mode: el.mode,
          }
        : {}),
      ...(el instanceof ShapeElementModel
        ? {
            styleBindings:
              shapeStyles &&
              (['fillColor', 'strokeColor', 'strokeWidth'] as const)
                .map(field =>
                  shapeStyles.get(shapeStyleBindingKey(el.id, field))
                )
                .filter(Boolean),
            displayFillColor: el.displayFillColor,
            displayStrokeColor: el.displayStrokeColor,
            displayStrokeWidth: el.displayStrokeWidth,
            displayFilled: el.displayFilled,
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
      blockId: model.id,
      elementId: model.id,
      kind: model.flavour,
      xywh: (model.props as Record<string, unknown>).xywh,
      ...(model instanceof FrameBlockModel
        ? {
            title: model.props.title.toString(),
            displayTitle: model.displayTitle,
            liveLabel: model.liveLabel,
            labelBinding:
              bindings?.get(model.id)?.kind === 'frame'
                ? bindings.get(model.id)
                : undefined,
          }
        : {}),
    }));
    return {
      ...pageOf([...blocks, ...elements], call.args.offset),
      revision: revisionOf(store.spaceDoc),
    };
  }
  // A preview must not split an in-progress editor undo group.
  if (
    call.name === 'layout_canvas' &&
    (call.args.preview !== false || call.args.mode === 'inspect')
  )
    return layout(store, call.args);
  if (call.name === 'batch_canvas' && call.args.preview !== false)
    return batchCanvas(store, call.args);
  store.captureSync();
  try {
    if (call.name === 'batch_canvas') return batchCanvas(store, call.args);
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
      if (call.args.label !== undefined) requireUnboundLabel(store, element.id);
      requireUnboundProperties(store, element.id, call.args);
      surface.updateElement(
        element.id,
        connectorStyle(call.args, element.source.id, element.target.id, element)
      );
      return { elementId: element.id };
    }
    if (call.name === 'add_canvas_element') {
      const { kind, bounds, text, fill, stroke } = call.args;
      const rect = xywh(bounds);
      if (call.args.preset && ['note', 'frame'].includes(kind))
        throw new McpError('Presets apply only to shapes.');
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
      const icon =
        call.args.icon ??
        (call.args.preset
          ? findShapePreset(call.args.preset)?.glyph
          : undefined);
      if (icon !== undefined)
        surface.getElementById(elementId)?.yMap.set('shapeIcon', icon);
      return { elementId };
    }
    if (call.name === 'draw_path') {
      const { points, width, color, pressure, pen } = call.args;
      if (pressure && pressure.length !== points.length)
        throw new McpError('Supply one pressure per point.', 'INVALID_STROKE');
      return {
        elementId: surface.addElement({
          type: 'brush',
          points: pressure
            ? points.map(([x, y], i) => [x, y, pressure[i]])
            : points,
          inkStyle: pen,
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
        throw new McpError('Select at least two different elements.');
      const shapes = ids.map(id => {
        const el = surface.getElementById(id);
        const supported =
          call.name === 'group_canvas'
            ? ['shape', 'brush', 'text', 'connector', 'group']
            : ['shape'];
        if (!el || !supported.includes(el.type) || el.isLocked() || el.group)
          throw new McpError('Select unlocked, ungrouped compatible elements.');
        return el;
      });
      if (call.name === 'group_canvas') {
        return {
          elementId: surface.addElement({
            type: 'group',
            title: call.args.title,
            children: Object.fromEntries(ids.map(id => [id, true])),
          }),
        };
      }
      const boxes = new Map(shapes.map(e => [e.id, visibleBox(e)]));
      const next = alignBoxes(boxes, ids, call.args.edge);
      store.transact(() => {
        for (const e of shapes) {
          const bounds = translatedBox(
            e,
            requireBox(boxes, e.id),
            requireBox(next, e.id)
          );
          if (e.x !== bounds.x || e.y !== bounds.y)
            surface.updateElement(e.id, { xywh: xywh(bounds) });
        }
      });
      return { aligned: ids };
    }
    const { elementId } = call.args;
    const element = surface.getElementById(elementId);
    const frame = store.getModelById(elementId);
    if (
      call.name === 'style_canvas_element' &&
      frame instanceof FrameBlockModel &&
      frame.parent?.flavour === 'affine:surface'
    ) {
      const {
        text,
        locked,
        fill,
        stroke,
        rotate,
        icon,
        fontSize,
        borderWidth,
        borderStyle,
        preset,
      } = call.args;
      if (
        [
          fill,
          stroke,
          rotate,
          icon,
          fontSize,
          borderWidth,
          borderStyle,
          preset,
        ].some(v => v !== undefined)
      )
        throw new McpError('Frames support only a name and lock state.');
      if (
        frame.isLocked() &&
        !(locked === false && frame.lockedBySelf && text === undefined)
      )
        throw new McpError('Locked frame.', 'ELEMENT_LOCKED');
      if (text !== undefined) requireUnboundLabel(store, elementId);
      store.updateBlock(frame, {
        ...(text !== undefined ? { title: new Text(text) } : {}),
        ...(locked !== undefined ? { lockedBySelf: locked } : {}),
      });
      return {
        elementId,
        title: text ?? frame.props.title.toString(),
        locked: locked ?? frame.isLocked(),
      };
    }
    const unlockSelf =
      call.name === 'style_canvas_element' &&
      element instanceof GroupElementModel &&
      call.args.locked === false &&
      element.lockedBySelf &&
      !element.group &&
      call.args.text === undefined;
    if (element?.isLocked() && !unlockSelf)
      throw new McpError('Locked element.', 'ELEMENT_LOCKED');
    if (
      element?.group &&
      (call.name === 'move_canvas_element' ||
        (call.name === 'style_canvas_element' &&
          call.args.rotate !== undefined))
    )
      throw new McpError(
        'Move the group as a whole or ungroup it first.',
        'ELEMENT_LOCKED'
      );
    if (call.name === 'ungroup_canvas') {
      if (!(element instanceof GroupElementModel) || element.group)
        throw new McpError('Choose a top-level group.');
      const children = [...element.childElements];
      if (children.some(c => c.isLocked()))
        throw new McpError('Group contains a locked element.');
      // Ungroup preserves descendants; only the disappearing container and
      // its incident connectors require a binding preflight.
      if (
        hasCanvasBinding(store.spaceDoc, elementId) ||
        surface
          .getConnectors(elementId)
          .some(connector => hasCanvasBinding(store.spaceDoc, connector.id))
      )
        throw new McpError(
          'Release authority and unlink bound group endpoints before ungrouping.',
          'IN_USE',
          { elementId }
        );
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
      if (element instanceof GroupElementModel) {
        const {
          text,
          locked,
          fill,
          stroke,
          rotate,
          icon,
          fontSize,
          borderWidth,
          borderStyle,
          preset,
        } = call.args;
        if (
          [
            fill,
            stroke,
            rotate,
            icon,
            fontSize,
            borderWidth,
            borderStyle,
            preset,
          ].some(v => v !== undefined)
        )
          throw new McpError('Groups support only a name and lock state.');
        if (text !== undefined) requireUnboundLabel(store, elementId);
        store.transact(() => {
          if (text !== undefined)
            surface.updateElement(elementId, { title: new YText(text) });
          if (locked !== undefined)
            surface.updateElement(elementId, { lockedBySelf: locked });
        });
        return {
          elementId,
          title: text ?? element.title.toString(),
          locked: locked ?? element.isLocked(),
        };
      }
      if (call.args.locked !== undefined)
        throw new McpError('Use locked only for a group.');
      if (element?.type !== 'shape') throw new McpError('Choose a shape.');
      if (call.args.text !== undefined) requireUnboundLabel(store, element.id);
      const { fill, stroke, rotate } = call.args;
      const patch = {
        ...(fill ? { fillColor: fill, filled: true } : {}),
        ...(stroke ? { strokeColor: stroke } : {}),
        ...shapeStyle(
          call.args,
          element.yMap.get('text')?.toString(),
          String(element.yMap.get('shapeIcon') ?? '')
        ),
        ...(rotate !== undefined ? { rotate } : {}),
      };
      requireUnboundShapeStyle(store, elementId, patch);
      surface.updateElement(elementId, patch);
      const icon =
        call.args.icon ??
        (call.args.preset
          ? findShapePreset(call.args.preset)?.glyph
          : undefined);
      if (icon !== undefined) element.yMap.set('shapeIcon', icon);
      return { elementId };
    }
    if (call.name === 'delete_canvas_element') {
      if (!element || !['shape', 'brush', 'connector'].includes(element.type))
        throw new McpError('Choose a shape, brush stroke or connector.');
      if (hasCanvasBinding(store.spaceDoc, elementId))
        throw new McpError(
          'Release authority and unlink bound canvas values before deletion.',
          'IN_USE',
          { elementId }
        );
      if (element.type === 'shape')
        for (const connector of surface.elementModels)
          if (
            connector instanceof ConnectorElementModel &&
            (connector.source.id === elementId ||
              connector.target.id === elementId)
          ) {
            requireUnboundLabel(store, connector.id);
            requireUnboundProperties(store, connector.id);
          }
      const reason = surface.checkDeletion([elementId]);
      if (reason) throw new McpError(reason, 'IN_USE', { elementId });
      surface.deleteElement(elementId);
      return { removed: elementId };
    }
    const rect = xywh(call.args.bounds);
    if (element instanceof GroupElementModel) {
      const [x, y, w, h] = element.deserializedXYWH;
      const { x: nextX, y: nextY, width, height } = call.args.bounds;
      if (Math.abs(width - w) > 0.001 || Math.abs(height - h) > 0.001)
        throw new McpError('Translate a group without changing its size.');
      const dx = nextX - x,
        dy = nextY - y;
      const ids = new Set(
        element.descendantElements
          .filter(e => !(e instanceof GroupElementModel))
          .map(e => e.id)
      );
      const leaves = [...ids].map(id => {
        const item = surface.getElementById(id);
        if (!item || item.isLocked())
          throw new McpError('Group contains a locked or unsupported member.');
        return item;
      });
      for (const item of leaves) {
        if (item instanceof ConnectorElementModel) {
          if ([item.source.id, item.target.id].some(id => id && !ids.has(id)))
            throw new McpError(
              'Group contains a connector attached outside the group.'
            );
        } else if (!['shape', 'brush', 'text'].includes(item.type))
          throw new McpError('Group contains an unsupported member.');
      }
      store.transact(() => {
        for (const item of leaves) {
          if (item instanceof ConnectorElementModel) {
            surface.updateElement(item.id, {
              waypoints: item.waypoints?.map(
                ([a, b]) => [a + dx, b + dy] as [number, number]
              ),
              ...(item.source.id || !item.source.position
                ? {}
                : {
                    source: {
                      position: [
                        item.source.position[0] + dx,
                        item.source.position[1] + dy,
                      ] as [number, number],
                    },
                  }),
              ...(item.target.id || !item.target.position
                ? {}
                : {
                    target: {
                      position: [
                        item.target.position[0] + dx,
                        item.target.position[1] + dy,
                      ] as [number, number],
                    },
                  }),
            });
          } else {
            const [a, b, c, d] = item.deserializedXYWH;
            surface.updateElement(item.id, {
              xywh: xywh({ x: a + dx, y: b + dy, width: c, height: d }),
            });
          }
        }
      });
      for (const leaf of leaves) settleLabel(surface, leaf.id);
      return { elementId, xywh: rect, movedIds: [...ids] };
    }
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

// The normal watcher runs in a microtask. Resolve geometry before committing
// the batch, so label placement belongs to the same revision and undo item.
function settleLabel(surface: ReturnType<typeof surfaceOf>, id: string) {
  const element = surface.getElementById(id);
  if (element instanceof ConnectorElementModel && element.labelDisplay)
    ConnectorPathGenerator.updatePath(element, null, key =>
      surface.getElementById(key)
    );
}
function diagramLink(
  e: ConnectorElementModel,
  boxes: Map<string, Args<'move_canvas_element'>['bounds']>,
  bound: boolean
): Link | undefined {
  const { source, target } = e;
  if (source.id && target.id && boxes.has(source.id) && boxes.has(target.id))
    return {
      from: source.id,
      to: target.id,
      start: source.position ?? [1, 0.5],
      end: target.position ?? [0, 0.5],
      id: e.id,
      locked: e.isLocked() || !!e.group,
      curve: e.mode === ConnectorMode.Curve,
      label:
        bound ||
        ((e.liveLabel !== undefined || e.labelDisplay) && e.displayLabelText)
          ? {
              width: bound
                ? Math.max(160, Math.min(512, e.labelSize[0]))
                : e.labelSize[0],
              height: bound
                ? Math.max(32, Math.min(160, e.labelSize[1]))
                : e.labelSize[1],
              distance: e.labelOffset?.distance ?? 0.5,
            }
          : undefined,
      via: e.waypoints ?? [],
    };
  return;
}
type LayoutShape = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  elementBound: { x: number; y: number; w: number; h: number };
};

function visibleBox(shape: LayoutShape): Box {
  const { x, y, w, h } = shape.elementBound;
  return { x, y, width: w, height: h };
}

function translatedBox(shape: LayoutShape, before: Box, after: Box): Box {
  return {
    x: shape.x + (after.x - before.x),
    y: shape.y + (after.y - before.y),
    width: shape.w,
    height: shape.h,
  };
}

function place(
  boxes: Map<string, Box>,
  links: Link[],
  ids: string[],
  args: Args<'layout_canvas'>
) {
  const right = args.direction !== 'down';
  switch (args.mode) {
    case 'inspect':
      return boxes;
    case 'align':
      if (!args.edge || ids.length < 2)
        throw new McpError('Choose an edge and at least two shapes.');
      return alignBoxes(boxes, ids, args.edge);
    case 'distribute':
      if (ids.length < 2 || (ids.length === 2 && args.gap === undefined))
        throw new McpError(
          'Choose three shapes or provide a gap for two shapes.'
        );
      return distributeBoxes(boxes, ids, right, args.gap);
    case 'resolve':
      return resolveOverlaps(boxes, ids, right, args.gap ?? 16);
    case 'grid': {
      const step = args.gridStep;
      if (!step) throw new McpError('Provide gridStep in model units.');
      const next = new Map(boxes);
      for (const id of ids) {
        const box = requireBox(boxes, id);
        next.set(id, {
          ...box,
          x: Math.round(box.x / step) * step,
          y: Math.round(box.y / step) * step,
        });
      }
      return next;
    }
    default:
      return arrange(boxes, links, ids, right, args.gap ?? 70);
  }
}

function layout(store: Store, args: Args<'layout_canvas'>) {
  const preview = args.mode === 'inspect' || previewOnly(store, args);
  const surface = surfaceOf(store);
  const shapes = surface.elementModels.filter(el => el.type === 'shape');
  if (shapes.length > 500)
    throw new McpError('Layout supports up to 500 shapes.');
  const boxes = new Map(shapes.map(e => [e.id, visibleBox(e)]));
  const available = new Map(
    shapes.filter(e => !e.isLocked() && !e.group).map(e => [e.id, e])
  );
  if (args.mode && args.mode !== 'inspect' && !args.elementIds)
    throw new McpError(
      'Choose elementIds for this selection.',
      'SELECTION_REQUIRED'
    );
  const ids =
    args.mode === 'inspect'
      ? []
      : [...new Set(args.elementIds ?? available.keys())];
  if (!ids.length && args.mode !== 'inspect')
    throw new McpError('Select unlocked, ungrouped shapes.');
  for (const id of ids)
    if (!available.has(id)) batchTarget(surface, id, 'shape');
  const links: Link[] = [];
  for (const e of surface.elementModels) {
    if (!(e instanceof ConnectorElementModel)) continue;
    const link = diagramLink(e, boxes, hasBoundLabel(store, e.id));
    if (link) links.push(link);
  }
  if (links.reduce((n, l) => n + l.via.length + 1, 0) > 1500)
    throw new McpError('Too many segments to check safely.');
  const next = place(boxes, links, ids, args);
  const moving = new Set<string>();
  const positions = ids.map(id => {
    const model = available.get(id);
    if (!model) throw new McpError('Shape unavailable.', 'INVALID_TARGET');
    const before = requireBox(boxes, id),
      after = requireBox(next, id);
    if (before.x !== after.x || before.y !== after.y) moving.add(id);
    return { id, bounds: translatedBox(model, before, after) };
  });
  const routed =
    args.reroute === false || !moving.size
      ? links
      : routeLinks(next, links, moving);
  const routes = routed.flatMap((link, index) =>
    link === links[index] || !link.id
      ? []
      : [
          {
            elementId: link.id,
            source: { id: link.from, position: link.start },
            target: { id: link.to, position: link.end },
            waypoints: link.via,
          },
        ]
  );
  const before = inspectLayout(boxes, links),
    after = inspectLayout(next, routed);
  if (!preview && moving.size)
    store.transact(() => {
      for (const { id, bounds } of positions)
        if (moving.has(id)) surface.updateElement(id, { xywh: xywh(bounds) });
      for (const { elementId, ...props } of routes)
        surface.updateElement(elementId, props);
      for (const { elementId } of routes) settleLabel(surface, elementId);
    });
  return {
    positions,
    movedIds: [...moving],
    routes,
    before,
    after,
    preview,
    revision: revisionOf(store.spaceDoc),
  };
}

type BatchOp = Args<'batch_canvas'>['operations'][number];
type CanvasSurface = ReturnType<typeof surfaceOf>;

function batchTarget(
  surface: CanvasSurface,
  id: string,
  type?: 'shape' | 'connector'
) {
  const item = surface.getElementById(id);
  if (
    !item ||
    (type
      ? item.type !== type
      : item.type !== 'shape' && item.type !== 'connector')
  )
    throw new McpError(
      'Choose an existing shape or connector on this page.',
      'INVALID_TARGET',
      { elementId: id }
    );
  if (item.isLocked() || item.group)
    throw new McpError(
      'Choose an unlocked, ungrouped element.',
      'ELEMENT_LOCKED',
      { elementId: id }
    );
  return item;
}

function shapePatch(
  op: Extract<BatchOp, { kind: 'shape' | 'update_shape' }>,
  previous?: ReturnType<typeof batchTarget>
) {
  return {
    ...(op.shape ? { shapeType: op.shape } : {}),
    ...(op.bounds ? { xywh: xywh(op.bounds) } : {}),
    ...(op.fill ? { filled: true, fillColor: op.fill } : {}),
    ...(op.stroke ? { strokeColor: op.stroke } : {}),
    ...('rotate' in op && op.rotate !== undefined ? { rotate: op.rotate } : {}),
    ...shapeStyle(
      op,
      previous?.yMap.get('text')?.toString(),
      String(previous?.yMap.get('shapeIcon') ?? '')
    ),
  };
}

export function batchCanvas(store: Store, args: Args<'batch_canvas'>) {
  const surface = surfaceOf(store);
  const preview = args.preview !== false;
  if (!preview && !args.expectedRevision)
    throw new McpError(
      'Preview first and supply expectedRevision.',
      'REVISION_REQUIRED'
    );

  // Compute the final graph first. Existing IDs and temporary keys use one
  // namespace so a typo cannot silently redirect an edge to a different node.
  const boxes = new Map(
    surface.elementModels
      .filter(e => e.type === 'shape')
      .map(e => [e.id, visibleBox(e)])
  );
  const keys = new Set<string>();
  const touched = new Set<string>();
  const removed = new Set<string>();
  const moved = new Set<string>();
  const modifiedLinks = new Set<string>();
  const nodes: Extract<BatchOp, { kind: 'shape' | 'update_shape' }>[] = [];
  const edges: Extract<BatchOp, { kind: 'connector' | 'update_connector' }>[] =
    [];
  for (const op of args.operations) {
    if ('key' in op) {
      if (
        keys.has(op.key) ||
        surface.getElementById(op.key) ||
        store.getModelById(op.key)
      )
        throw new McpError('Use unique temporary keys.', 'DUPLICATE_KEY', {
          key: op.key,
        });
      keys.add(op.key);
    } else {
      if (touched.has(op.elementId))
        throw new McpError(
          'Combine edits to the same element in one operation.',
          'DUPLICATE_TARGET',
          { elementId: op.elementId }
        );
      touched.add(op.elementId);
      batchTarget(
        surface,
        op.elementId,
        op.kind === 'delete'
          ? undefined
          : op.kind === 'update_shape'
            ? 'shape'
            : 'connector'
      );
      if (op.kind === 'delete') {
        if (hasCanvasBinding(store.spaceDoc, op.elementId))
          throw new McpError(
            'Release authority and unlink bound canvas values before deletion.',
            'IN_USE',
            { elementId: op.elementId }
          );
        removed.add(op.elementId);
        boxes.delete(op.elementId);
        continue;
      }
      if (
        (op.kind === 'update_shape' && op.text !== undefined) ||
        (op.kind === 'update_connector' && op.label !== undefined)
      )
        requireUnboundLabel(store, op.elementId);
      if (op.kind === 'update_connector')
        requireUnboundProperties(store, op.elementId, op);
      if (op.kind === 'update_shape')
        requireUnboundShapeStyle(
          store,
          op.elementId,
          shapePatch(op, surface.getElementById(op.elementId) ?? undefined)
        );

      if (Object.keys(op).length === 2)
        throw new McpError('Provide at least one change.', 'EMPTY_UPDATE', {
          elementId: op.elementId,
        });
    }
    if (op.kind === 'shape' || op.kind === 'update_shape') {
      if (op.preset && !findShapePreset(op.preset))
        throw new McpError('Unknown shape preset.', 'INVALID_PRESET');
      const id = op.kind === 'shape' ? op.key : op.elementId;
      if (op.bounds || op.rotate !== undefined) {
        const previous =
          op.kind === 'update_shape' ? surface.getElementById(id) : undefined;
        const bounds =
          op.bounds ??
          (previous && {
            x: previous.x,
            y: previous.y,
            width: previous.w,
            height: previous.h,
          });
        if (!bounds) throw new McpError('Shape unavailable.', 'INVALID_TARGET');
        const rotate = op.rotate ?? previous?.rotate ?? 0;
        if (rotate) {
          const { x, y, w, h } = getBoundWithRotation({
            x: bounds.x,
            y: bounds.y,
            w: bounds.width,
            h: bounds.height,
            rotate,
          });
          boxes.set(id, { x, y, width: w, height: h });
        } else boxes.set(id, bounds);
      }
      if (op.bounds || op.shape || op.preset || op.rotate !== undefined)
        moved.add(id);
      nodes.push(op);
    } else {
      if (op.kind === 'update_connector') modifiedLinks.add(op.elementId);
      edges.push(op);
    }
  }

  const links: Link[] = [];
  const recalculate = new Set<string>();
  for (const e of surface.elementModels) {
    if (
      !(e instanceof ConnectorElementModel) ||
      removed.has(e.id) ||
      modifiedLinks.has(e.id)
    )
      continue;
    const a = e.source.id,
      b = e.target.id;
    if ((a && removed.has(a)) || (b && removed.has(b)))
      throw new McpError(
        'Delete or reconnect this link in the same batch.',
        'IN_USE',
        { elementId: e.id }
      );
    if ((a && moved.has(a)) || (b && moved.has(b))) {
      batchTarget(surface, e.id, 'connector');
      recalculate.add(e.id);
    }
    const link = diagramLink(e, boxes, hasBoundLabel(store, e.id));
    if (link) links.push(link);
  }

  const planned = edges.map(op => {
    const old =
      op.kind === 'update_connector'
        ? (surface.getElementById(op.elementId) as ConnectorElementModel)
        : undefined;
    const from = op.from ?? old?.source.id,
      to = op.to ?? old?.target.id;
    const key = op.kind === 'connector' ? op.key : op.elementId;
    if (!from || !to || from === to || !boxes.has(from) || !boxes.has(to))
      throw new McpError(
        'Connect two different, surviving shape IDs or keys.',
        'INVALID_ENDPOINT',
        { key }
      );
    const props = connectorStyle(
      { ...op, docId: args.docId, from, to },
      from,
      to,
      old
    );
    const bound = !!old && hasBoundLabel(store, old.id);
    const label =
      op.label ?? (old?.labelDisplay ? old.text?.toString() : undefined);
    links.push({
      id: key,
      from,
      to,
      start: props.source.position,
      end: props.target.position,
      via: props.waypoints,
      curve: props.mode === ConnectorMode.Curve,
      label:
        label || bound
          ? {
              width: bound
                ? Math.max(160, Math.min(512, old?.labelSize[0] ?? 160))
                : (props.labelXYWH?.[2] ?? old?.labelSize[0] ?? 80),
              height: bound
                ? Math.max(32, Math.min(160, old?.labelSize[1] ?? 32))
                : (props.labelXYWH?.[3] ?? old?.labelSize[1] ?? 24),
              distance:
                props.labelOffset?.distance ??
                old?.labelOffset?.distance ??
                0.5,
            }
          : undefined,
    });
    return { op, from, to, props };
  });
  if (
    boxes.size > 500 ||
    links.reduce((n, l) => n + l.via.length + 1, 0) > 1500
  )
    throw new McpError(
      'Diagram too large for batch collision checks.',
      'CANVAS_LIMIT'
    );
  const report = inspectLayout(boxes, links);
  const created = new Map<string, string>();
  const resolve = (key: string) => created.get(key) ?? key;
  if (!preview)
    store.spaceDoc.transact(() => {
      for (const op of nodes) {
        const update = op.kind === 'update_shape';
        const previous = update
          ? batchTarget(surface, op.elementId, 'shape')
          : undefined;
        const props = shapePatch(op, previous);
        const id = update
          ? op.elementId
          : surface.addElement({ type: 'shape', ...props });
        if (update) surface.updateElement(id, props);
        else created.set(op.key, id);
        const icon =
          op.icon ??
          (op.preset ? findShapePreset(op.preset)?.glyph : undefined);
        if (icon !== undefined)
          surface.getElementById(id)?.yMap.set('shapeIcon', icon);
      }
      for (const { op, from, to, props } of planned) {
        props.source.id = resolve(from);
        props.target.id = resolve(to);
        const update = op.kind === 'update_connector';
        const id = update
          ? op.elementId
          : surface.addElement({ type: 'connector', ...props });
        if (update) surface.updateElement(id, props);
        else created.set(op.key, id);
        recalculate.add(id);
      }
      for (const id of recalculate) settleLabel(surface, id);
      for (const id of removed) surface.deleteElement(id);
    });
  return {
    preview,
    report,
    revision: revisionOf(store.spaceDoc),
    results: args.operations.map(op => ({
      ...op,
      elementId: 'key' in op ? created.get(op.key) : op.elementId,
    })),
  };
}
