import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  ConnectorMode,
  GroupElementModel,
  NoteDisplayMode,
} from '@blocksuite/affine/model';
import { type Store, Text } from '@blocksuite/affine/store';
import { Text as YText } from 'yjs';

import { type Args, type Call, McpError, pageOf, requireBlock } from './access';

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
      stroke: el.yMap.get('strokeColor'),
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
    return pageOf([...blocks, ...elements], call.args.offset);
  }
  store.captureSync();
  try {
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
        ...(text ? { text: new YText(text) } : {}),
      });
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
      const { from, to, mode = 'orthogonal' } = call.args;
      if (from === to) throw new McpError('Choose two different items.');
      for (const id of [from, to]) {
        const element = surface.getElementById(id);
        if (!element) canvasBlock(store, id);
        else if (!element.connectable)
          throw new McpError('Choose a connectable shape.');
      }
      const modes = {
        straight: ConnectorMode.Straight,
        orthogonal: ConnectorMode.Orthogonal,
        curve: ConnectorMode.Curve,
      };
      return {
        elementId: surface.addElement({
          type: 'connector',
          mode: modes[mode],
          controllers: [],
          source: { id: from, position: [1, 0.5] },
          target: { id: to, position: [0, 0.5] },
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
      const { fill, stroke, text, rotate } = call.args;
      surface.updateElement(elementId, {
        ...(fill ? { fillColor: fill, filled: true } : {}),
        ...(stroke ? { strokeColor: stroke } : {}),
        ...(text !== undefined ? { text: new YText(text) } : {}),
        ...(rotate !== undefined ? { rotate } : {}),
      });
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
