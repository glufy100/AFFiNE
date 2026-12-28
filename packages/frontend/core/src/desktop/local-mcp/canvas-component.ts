import {
  canvasLabelBindings,
  connectorStyleBindings,
  shapeStyleBindings,
} from '@affine/core/components/spreadsheet/live-values';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import {
  ConnectorElementModel,
  GroupElementModel,
  ShapeElementModel,
  StrokeStyle,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { type Args, McpError } from './access';
import { surfaceOf } from './canvas';

const validHex = (value: unknown) =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : undefined;
const between = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

/** A read-only native diagram interchange: only shapes and internal links.
 * The existing strict batch_canvas schema validates all subsequent writes.
 * No document IDs, original element IDs, linked data or private attachments
 * are copied into the portable operations.
 */
export function exportCanvasComponent(
  store: Store,
  args: Args<'export_canvas_component'>
) {
  const surface = surfaceOf(store);
  const selected = new Set<string>();
  const warnings: string[] = [];
  const bindings = store.spaceDoc.share.has(spreadsheetKey)
    ? canvasLabelBindings(spreadsheetMap(store.spaceDoc))
    : new Map();
  for (const id of args.elementIds) {
    const model = surface.getElementById(id);
    if (!model)
      throw new McpError(
        'Choose canvas primitives or groups.',
        'INVALID_TARGET'
      );
    if (model instanceof GroupElementModel)
      model.descendantElements.forEach(e => selected.add(e.id));
    else selected.add(id);
  }
  if (selected.size > 100)
    throw new McpError('Component has too many members.', 'CANVAS_LIMIT');
  const shapes = surface.elementModels.filter(
    (e): e is ShapeElementModel =>
      selected.has(e.id) && e instanceof ShapeElementModel
  );
  if (!shapes.length)
    throw new McpError('Select at least one shape.', 'INVALID_TARGET');
  const selectedShapes = new Set(shapes.map(e => e.id));
  const links = surface.elementModels.filter(
    (e): e is ConnectorElementModel =>
      e instanceof ConnectorElementModel &&
      !!e.source.id &&
      !!e.target.id &&
      selectedShapes.has(e.source.id) &&
      selectedShapes.has(e.target.id)
  );
  if (
    store.spaceDoc.share.has(spreadsheetKey) &&
    [...connectorStyleBindings(spreadsheetMap(store.spaceDoc)).values()].some(
      binding => links.some(link => link.id === binding.elementId)
    )
  )
    warnings.push(
      'Live connector styles were reduced to authored styles; references and projected values were omitted.'
    );
  if (
    store.spaceDoc.share.has(spreadsheetKey) &&
    [...shapeStyleBindings(spreadsheetMap(store.spaceDoc)).values()].some(
      binding => shapes.some(shape => shape.id === binding.elementId)
    )
  )
    warnings.push(
      'Live shape styles were reduced to authored styles; references and projected values were omitted.'
    );
  for (const id of selected) {
    const e = surface.getElementById(id);
    if (
      !(e instanceof ShapeElementModel || e instanceof GroupElementModel) &&
      !links.some(l => l.id === id)
    )
      warnings.push('A non-shape member or external connector was omitted.');
  }
  if (
    [...selected, ...shapes.map(e => e.id), ...links.map(e => e.id)].some(id =>
      bindings.has(id)
    ) ||
    args.elementIds.some(id => bindings.has(id))
  )
    warnings.push(
      'Live canvas labels were reduced to their static fallback; references and projected values were omitted.'
    );
  if (shapes.length + links.length > 150)
    throw new McpError('Component exceeds batch limit.', 'CANVAS_LIMIT');
  const sourceX = Math.min(...shapes.map(e => e.x)),
    sourceY = Math.min(...shapes.map(e => e.y));
  const [x, y] = args.origin ?? [0, 0];
  const dx = x - sourceX,
    dy = y - sourceY;
  const keys = new Map(shapes.map((e, i) => [e.id, 'node-' + (i + 1)]));
  const operations: Args<'batch_canvas'>['operations'] = [];
  for (const e of shapes) {
    const bounds = { x: e.x + dx, y: e.y + dy, width: e.w, height: e.h };
    if (
      Object.values(bounds).some(v => !Number.isFinite(v)) ||
      Math.abs(bounds.x) > 1000000 ||
      Math.abs(bounds.y) > 1000000 ||
      e.w < 10 ||
      e.h < 10 ||
      e.w > 10000 ||
      e.h > 10000
    )
      throw new McpError(
        'Component bounds are outside batch limits.',
        'INVALID_BOUNDS'
      );
    const fill = e.filled ? validHex(e.fillColor) : undefined;
    const stroke = validHex(e.strokeColor);
    if ((e.filled && !fill) || !stroke || e.radius)
      warnings.push(
        'Theme color or corner styling may use destination defaults.'
      );
    operations.push({
      kind: 'shape',
      key: keys.get(e.id) as string,
      shape: e.shapeType,
      bounds,
      text: (e.text?.toString() ?? '').slice(0, 12000),
      ...(fill ? { fill } : {}),
      ...(stroke ? { stroke } : {}),
      rotate: between(e.rotate, -360, 360),
      fontSize: between(e.fontSize, 8, 144),
      borderWidth: between(e.strokeWidth, 0, 24),
      borderStyle: e.strokeStyle,
    });
  }
  for (const [i, e] of links.entries()) {
    const waypoints = e.waypoints?.map(
      ([a, b]) => [a + dx, b + dy] as [number, number]
    );
    if (
      waypoints?.some(p =>
        p.some(v => !Number.isFinite(v) || Math.abs(v) > 1000000)
      ) ||
      (waypoints?.length ?? 0) > 64
    )
      throw new McpError(
        'Component connector exceeds batch limits.',
        'INVALID_ROUTE'
      );
    const stroke = validHex(e.stroke);
    operations.push({
      kind: 'connector',
      key: 'link-' + (i + 1),
      from: keys.get(e.source.id as string) as string,
      to: keys.get(e.target.id as string) as string,
      mode: e.mode === 0 ? 'straight' : e.mode === 2 ? 'curve' : 'orthogonal',
      fromAnchor: e.source.position,
      toAnchor: e.target.position,
      ...(e.mode !== 2 && waypoints ? { waypoints } : {}),
      ...(stroke ? { stroke } : {}),
      width: between(e.strokeWidth, 0.5, 24),
      startStyle: e.frontEndpointStyle,
      endStyle: e.rearEndpointStyle,
      lineStyle: e.dotted
        ? 'dot'
        : e.strokeStyle === StrokeStyle.Dash
          ? 'dash'
          : 'solid',
      cornerRadius: between(e.cornerRadius ?? 0, 0, 128),
      jumpRadius: between(e.jumpRadius ?? 0, 0, 32),
      labelDistance: between(e.labelOffset.distance, 0, 1),
      label: e.text?.toString().slice(0, 256),
    });
  }
  return {
    format: 'affine-component-v1',
    ...(args.drawio ? { drawioXml: toDrawio(operations) } : {}),
    operations,
    warnings: [...new Set(warnings)],
    groupKeys: [...keys.values()],
    instructions:
      'Pass operations to batch_canvas on the destination with preview first, then group the returned shape IDs if desired.',
  };
}

type Operation = Args<'batch_canvas'>['operations'][number];
const esc = (s: unknown) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

export function toDrawio(operations: Operation[]) {
  const values: string[] = [];
  for (const op of operations) {
    if (op.kind === 'shape') {
      const { x, y, width, height } = op.bounds;
      const style = [
        op.shape === 'ellipse'
          ? 'ellipse'
          : op.shape === 'diamond'
            ? 'rhombus'
            : op.shape === 'triangle'
              ? 'triangle'
              : 'rounded=0',
        'whiteSpace=wrap',
        'html=0',
        op.fill ? 'fillColor=' + op.fill : '',
        op.stroke ? 'strokeColor=' + op.stroke : '',
        op.rotate ? 'rotation=' + op.rotate : '',
      ]
        .filter(Boolean)
        .join(';');
      values.push(
        `<mxCell id="${esc(op.key)}" value="${esc(op.text)}" style="${esc(style)}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`
      );
    } else if (op.kind === 'connector') {
      const style = [
        'html=0',
        op.mode === 'orthogonal' ? 'edgeStyle=orthogonalEdgeStyle' : '',
        op.cornerRadius ? 'rounded=1' : '',
        op.stroke ? 'strokeColor=' + op.stroke : '',
      ]
        .filter(Boolean)
        .join(';');
      const via = op.waypoints?.length
        ? `<Array as="points">${op.waypoints.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('')}</Array>`
        : '';
      values.push(
        `<mxCell id="${esc(op.key)}" value="${esc(op.label)}" style="${esc(style)}" edge="1" parent="1" source="${esc(op.from)}" target="${esc(op.to)}"><mxGeometry relative="1" as="geometry">${via}</mxGeometry></mxCell>`
      );
    }
  }
  return `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${values.join('')}</root></mxGraphModel>`;
}

export function parseDrawioCanvas(args: Args<'parse_drawio_canvas'>) {
  if (/<!DOCTYPE|<!ENTITY/i.test(args.xml))
    throw new McpError(
      'XML entities and external documents are not supported.',
      'INVALID_DIAGRAM'
    );
  const xml = new DOMParser().parseFromString(args.xml, 'application/xml');
  if (xml.querySelector('parsererror'))
    throw new McpError('Invalid XML document.', 'INVALID_DIAGRAM');
  const models = xml.querySelectorAll('mxGraphModel');
  if (models.length !== 1)
    throw new McpError(
      'Provide one uncompressed mxGraphModel diagram.',
      'INVALID_DIAGRAM'
    );
  const cells = [...models[0].querySelectorAll('root > mxCell')];
  if (cells.length > 152)
    throw new McpError('Too many diagram items.', 'CANVAS_LIMIT');
  const [dx, dy] = args.origin ?? [0, 0];
  const operations: Operation[] = [];
  const ids = new Map<string, string>();
  const warnings: string[] = [];
  const entries = (style: string) =>
    new Map(
      style.split(';').map(s => {
        const [key, ...v] = s.split('=');
        return [key, v.join('=')] as const;
      })
    );
  const num = (s: string | null, fallback: number) =>
    s === null ? fallback : Number(s);
  for (const cell of cells) {
    if (cell.getAttribute('vertex') !== '1') continue;
    const id = cell.getAttribute('id'),
      geo = cell.querySelector('mxGeometry');
    if (!id || ids.has(id) || !geo || cell.getAttribute('parent') !== '1') {
      warnings.push('A grouped or unsupported vertex was omitted.');
      continue;
    }
    const bounds = {
      x: num(geo.getAttribute('x'), 0) + dx,
      y: num(geo.getAttribute('y'), 0) + dy,
      width: num(geo.getAttribute('width'), 120),
      height: num(geo.getAttribute('height'), 60),
    };
    if (
      Object.values(bounds).some(v => !Number.isFinite(v)) ||
      Math.abs(bounds.x) > 1000000 ||
      Math.abs(bounds.y) > 1000000 ||
      bounds.width < 10 ||
      bounds.width > 10000 ||
      bounds.height < 10 ||
      bounds.height > 10000
    )
      throw new McpError('Vertex bounds are outside limits.', 'INVALID_BOUNDS');
    const style = entries(cell.getAttribute('style') ?? '');
    const shape = style.has('ellipse')
      ? 'ellipse'
      : style.has('rhombus')
        ? 'diamond'
        : style.has('triangle')
          ? 'triangle'
          : 'rect';
    const key = 'node-' + (ids.size + 1);
    ids.set(id, key);
    const fill = validHex(style.get('fillColor')),
      stroke = validHex(style.get('strokeColor'));
    const rotation = num(style.get('rotation') ?? null, 0);
    operations.push({
      kind: 'shape',
      key,
      shape,
      bounds,
      text: (cell.getAttribute('value') ?? '').slice(0, 12000),
      ...(fill ? { fill } : {}),
      ...(stroke ? { stroke } : {}),
      rotate: Number.isFinite(rotation) ? between(rotation, -360, 360) : 0,
    });
  }
  for (const [i, cell] of cells.entries()) {
    if (cell.getAttribute('edge') !== '1') continue;
    const from = ids.get(cell.getAttribute('source') ?? ''),
      to = ids.get(cell.getAttribute('target') ?? '');
    if (!from || !to || from === to) {
      warnings.push('An external or unsupported edge was omitted.');
      continue;
    }
    const style = entries(cell.getAttribute('style') ?? '');
    const stroke = validHex(style.get('strokeColor'));
    const points = [
      ...cell.querySelectorAll('mxGeometry > Array[as="points"] > mxPoint'),
    ].map(
      p =>
        [
          num(p.getAttribute('x'), 0) + dx,
          num(p.getAttribute('y'), 0) + dy,
        ] as [number, number]
    );
    if (
      points.length > 64 ||
      points.some(p =>
        p.some(v => !Number.isFinite(v) || Math.abs(v) > 1000000)
      )
    )
      throw new McpError('Edge route exceeds limits.', 'INVALID_ROUTE');
    operations.push({
      kind: 'connector',
      key: 'edge-' + i,
      from,
      to,
      mode:
        style.get('edgeStyle') === 'orthogonalEdgeStyle'
          ? 'orthogonal'
          : 'straight',
      cornerRadius: style.get('rounded') === '1' ? 8 : 0,
      label: (cell.getAttribute('value') ?? '').slice(0, 256),
      ...(stroke ? { stroke } : {}),
      ...(points.length ? { waypoints: points } : {}),
    });
  }
  if (!operations.length || operations.length > 150)
    throw new McpError(
      'No supported items or diagram too large.',
      'CANVAS_LIMIT'
    );
  return {
    format: 'affine-component-v1',
    operations,
    warnings: [...new Set(warnings)],
    instructions:
      'Preview operations using batch_canvas before applying. Groups, icons, markup and unsupported styles are not reconstructed.',
  };
}
