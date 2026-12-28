import { chartBlockFlavour } from '@affine/core/blocksuite/chart/model';
import { chartSource } from '@affine/core/blocksuite/chart/table-source';
import { buttonSchema } from '@affine/core/blocksuite/linked-data/actions';
import { label } from '@affine/core/blocksuite/linked-data/labels';
import {
  buttonFlavour,
  type ButtonModel,
  linkedDataFlavour,
  type LinkedDataModel,
} from '@affine/core/blocksuite/linked-data/model';
import { parsePlacement } from '@affine/core/components/spreadsheet/canvas-layout';
import { sheetCheckboxState } from '@affine/core/components/spreadsheet/cell-checkbox';
import { renderChart } from '@affine/core/components/spreadsheet/chart-image';
import {
  chartsIn,
  chartSnapshot,
} from '@affine/core/components/spreadsheet/chart-model';
import {
  address,
  calculateSheet,
  columnName,
  sheetColumns,
  type SheetMap,
  sheetRows,
} from '@affine/core/components/spreadsheet/model';
import {
  contains,
  gridSize,
  hiddenRows,
  merges,
  sheetRules,
} from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { ConnectorPathGenerator } from '@blocksuite/affine/gfx/connector';
import {
  BrushElementModel,
  connectorCrossingPaths,
  ConnectorElementModel,
  ConnectorMode,
  FrameBlockModel,
  GroupElementModel,
  NoteDisplayMode,
  PointStyle,
  ShapeElementModel,
} from '@blocksuite/affine/model';
import type { BlockModel, Store } from '@blocksuite/affine/store';
import {
  getBezierParameters,
  getBezierPoint,
  inkOpacity,
  Polyline,
  roundedPolylinePath,
} from '@blocksuite/global/gfx';
import { GfxBlockElementModel } from '@blocksuite/std/gfx';

import { McpError } from './access';
import { surfaceOf } from './canvas';
import { append, ink, ns } from './canvas-svg';
import { drawLinkedView } from './canvas-views';
import { listCharts } from './charts';
import { at, type Box } from './layout';

// All text goes through textContent. Only literal colors can become SVG paints,
// so a document cannot introduce external resources or style declarations.
function color(value: unknown, fallback: string) {
  if (value && typeof value === 'object')
    value =
      'light' in value
        ? value.light
        : 'normal' in value
          ? value.normal
          : undefined;
  return typeof value === 'string' &&
    /^(?:#[a-f0-9]{3,8}|rgba?\([\d.,%\s]+\)|transparent)$/i.test(value)
    ? value
    : fallback;
}

export type CanvasWarning = { elementId: string; code: string };
export type RasterSlot = {
  id: string;
  source: string;
  box: Box;
  placeholder: SVGGElement;
};

// The floating sheet and charts placed from the sheet UI live in the
// spreadsheet map rather than as surface children. Export only the visible
// grid window from A1, respecting filters and cells covered by a merge.
function drawSheet(parent: SVGElement, map: SheetMap, box: Box) {
  const grid = append(parent, 'svg', { ...box, overflow: 'hidden' });
  const read = calculateSheet(map, 'display');
  const hidden = hiddenRows(sheetRules(map), read);
  const merged = merges(map);
  let y = 0,
    count = 0;
  for (let row = -1; row < sheetRows && y < box.height; row++) {
    if (hidden.has(row)) continue;
    const height = row < 0 ? 26 : gridSize(map, 'row', row, 30);
    let x = 0;
    for (let column = -1; column < sheetColumns && x < box.width; column++) {
      if (++count > 5000)
        throw new McpError(
          'Floating sheet exceeds 5000 visible cells.',
          'CANVAS_LIMIT'
        );
      const width = column < 0 ? 42 : gridSize(map, 'column', column, 112);
      const header = row < 0 || column < 0;
      const cover = header
        ? undefined
        : merged.find(r => contains(r, { row, column }));
      if (!cover || (cover.a.column === column && cover.a.row === row)) {
        let w = width,
          h = height;
        if (cover) {
          for (
            let j = column + 1;
            j <= cover.b.column && x + w < box.width;
            j++
          )
            w += gridSize(map, 'column', j, 112);
          for (let i = row + 1; i <= cover.b.row && y + h < box.height; i++)
            if (!hidden.has(i)) h += gridSize(map, 'row', i, 30);
        }
        append(grid, 'rect', {
          x,
          y,
          width: w,
          height: h,
          fill: header ? '#eff3fa' : 'white',
          stroke: '#cbd5e1',
        });
        const cell = address(row, column);
        const check = header ? undefined : sheetCheckboxState(map, cell);
        const label =
          row < 0
            ? columnName(column)
            : column < 0
              ? String(row + 1)
              : check === undefined
                ? read(cell)
                : check
                  ? '☑'
                  : '☐';
        if (label)
          append(
            grid,
            'text',
            {
              x: x + 6,
              y: y + height / 2,
              fill: ink,
              'dominant-baseline': 'central',
              'font-size': 13,
            },
            label.slice(0, Math.floor((w - 10) / 8))
          );
      }
      x += width;
    }
    y += height;
  }
}

// Use the document model directly. No editor, layout polling, network font
// loading or HTML screenshots are needed, even for an unopened page.
export function vectorDiagram(
  store: Store,
  crop: Box | undefined,
  sources: ReadonlyMap<string, Store>
) {
  const surface = surfaceOf(store);
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('font-family', 'system-ui, sans-serif');
  const warnings: CanvasWarning[] = [];
  const images: RasterSlot[] = [];
  const visible = (b: Box) =>
    !crop ||
    (b.x + b.width >= crop.x &&
      b.y + b.height >= crop.y &&
      b.x <= crop.x + crop.width &&
      b.y <= crop.y + crop.height);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  function include(x: number, y: number, pad = 0) {
    if (!Number.isFinite(x + y + pad))
      throw new McpError('Malformed canvas bounds.', 'INVALID_BOUNDS');
    left = Math.min(left, x - pad);
    top = Math.min(top, y - pad);
    right = Math.max(right, x + pad);
    bottom = Math.max(bottom, y + pad);
  }
  const blocks = [
    ...surface.children,
    ...store.getModelsByFlavour(['affine:note']),
  ].filter(
    (model): model is GfxBlockElementModel =>
      model instanceof GfxBlockElementModel &&
      !(
        model.flavour === 'affine:note' &&
        'displayMode' in model.props &&
        model.props.displayMode === NoteDisplayMode.DocOnly
      )
  );
  const blockIndex = new Map(blocks.map(model => [model.id, model]));
  const frameLayer = append(svg, 'g', { 'data-layer': 'frames' });
  const content = append(svg, 'g', { 'data-layer': 'blocks' });
  const shapes = append(svg, 'g', { 'data-layer': 'drawing' });
  const edges = append(svg, 'g', { 'data-layer': 'connectors' });
  const measure = document.createElement('canvas').getContext('2d');
  function lines(value: string, size: number, width: number) {
    const out: string[] = [];
    if (measure) measure.font = size + 'px system-ui, sans-serif';
    for (const paragraph of value.split('\n')) {
      let line = '',
        length = 0;
      for (const token of paragraph.split(/(\s+)/)) {
        const w =
          measure?.measureText(token).width ?? token.length * size * 0.6;
        if (length + w > width && line) {
          out.push(line.trimEnd());
          line = '';
          length = 0;
        }
        if (w > width) {
          for (const char of token) {
            const cw = measure?.measureText(char).width ?? size;
            if (length + cw > width && line) {
              out.push(line);
              line = '';
              length = 0;
            }
            line += char;
            length += cw;
          }
        } else {
          line += token;
          length += w;
        }
      }
      out.push(line);
    }
    return out;
  }
  function blockContent(
    parent: SVGElement,
    block: BlockModel,
    box: Box
  ): number {
    const { x, y, width, height } = box;
    if (block.flavour === 'affine:component-instance') {
      // Detached export does not acquire the canonical group. This
      // deliberately never rasterizes a cached private source projection.
      append(parent, 'rect', {
        ...box,
        fill: '#f8fafc',
        stroke: '#94a3b8',
        rx: 5,
      });
      append(
        parent,
        'text',
        {
          x: x + 12,
          y: y + Math.min(height - 2, 24),
          fill: ink,
          'font-size': 12,
        },
        'Linked component (reference)'
      );
      warnings.push({ elementId: block.id, code: 'COMPONENT_REFERENCE_ONLY' });
      return height;
    }
    if (block.flavour === linkedDataFlavour) {
      const view = block as LinkedDataModel;
      const { source } = view.props;
      const target =
        source?.workspaceId === store.workspace.id
          ? sources.get(source.docId)
          : undefined;
      return drawLinkedView(parent, view, target, box, warnings, measure);
    }
    if (block.flavour === buttonFlavour) {
      const config = buttonSchema.safeParse(
        (block as ButtonModel).props.config
      ).data;
      const h = Math.min(height, 40);
      const w = Math.min(width, 340);
      const tint = {
        blue: '#1c66b2',
        teal: '#047465',
        purple: '#7250aa',
        orange: '#aa520e',
      }[config?.color ?? 'blue'];
      append(parent, 'rect', { x, y, width: w, height: h, fill: tint, rx: 7 });
      const name = config?.name || label('actionButton');
      append(
        parent,
        'text',
        {
          x: x + 12,
          y: y + Math.min(h - 5, 25),
          fill: 'white',
          'font-size': 14,
          'font-weight': 600,
        },
        '▶ ' + name.slice(0, Math.max(0, Math.floor(w / 8) - 4))
      );
      return h;
    }
    if (block.flavour === chartBlockFlavour) {
      const chart = listCharts(store, 0, block.id).results[0]?.snapshot;
      if (chart) {
        const el = renderChart(chart);
        const chartBox = { ...box, height: Math.min(height, width * 0.7) };
        for (const [k, v] of Object.entries(chartBox))
          el.setAttribute(k, String(v));
        parent.append(el);
        return chartBox.height;
      }
    }
    if (
      block.flavour === 'affine:table' ||
      block.flavour === 'affine:database'
    ) {
      const table = chartSource(store, block.id, false);
      if (table?.columns.length) {
        const w = width / table.columns.length;
        const rowHeight = 26;
        const rows = table.table ? table.rows : [null, ...table.rows];
        for (const [i, row] of rows.entries()) {
          if (i * rowHeight >= height) break;
          for (const [j, col] of table.columns.entries()) {
            const tx = x + j * w,
              ty = y + i * rowHeight;
            append(parent, 'rect', {
              x: tx,
              y: ty,
              width: w,
              height: rowHeight,
              fill: i ? 'white' : '#eff3fa',
              stroke: '#cbd5e1',
            });
            const value = row === null ? col.label : table.read(row, col.id);
            append(
              parent,
              'text',
              { x: tx + 5, y: ty + 18, fill: ink, 'font-size': 13 },
              value.slice(0, Math.max(1, Math.floor(w / 8) - 1))
            );
          }
        }
        return Math.min(height, rows.length * rowHeight);
      }
    }
    if (block.flavour === 'affine:divider') {
      append(parent, 'line', {
        x1: x,
        x2: x + width,
        y1: y + 10,
        y2: y + 10,
        stroke: '#bfc9d8',
      });
      return 20;
    }
    const props = block.props as Record<string, unknown>;
    if (
      block.flavour === 'affine:image' ||
      (!block.text && !block.children.length)
    ) {
      const cardHeight =
        block.flavour === 'affine:image'
          ? Math.min(height, width * 0.6)
          : Math.min(height, 56);
      const cardBox = { ...box, height: cardHeight };
      const group = append(parent, 'g', {});
      append(group, 'rect', {
        ...cardBox,
        fill: '#f2f5f9',
        stroke: '#c3cfda',
        rx: 4,
      });
      const label = String(
        props.caption || props.name || props.title || block.flavour.slice(7)
      );
      append(
        group,
        'text',
        {
          x: x + width / 2,
          y: y + cardHeight / 2,
          'text-anchor': 'middle',
          fill: ink,
          'font-size': 14,
        },
        label.slice(0, Math.floor(width / 8))
      );
      if (
        block.flavour === 'affine:image' &&
        typeof props.sourceId === 'string'
      )
        images.push({
          id: block.id,
          source: props.sourceId,
          box: cardBox,
          placeholder: group,
        });
      else warnings.push({ elementId: block.id, code: 'SIMPLIFIED_BLOCK' });
      return cardHeight;
    }
    const type = String(props.type ?? '');
    const size =
      ({ h1: 28, h2: 24, h3: 21, h4: 19 } as Record<string, number>)[type] ??
      16;
    const prefix =
      block.flavour === 'affine:list'
        ? type === 'todo'
          ? props.checked
            ? '☑ '
            : '☐ '
          : '• '
        : '';
    let used = 0;
    if (block.text) {
      for (const line of lines(prefix + block.text.toString(), size, width)) {
        if (used >= height) break;
        append(
          parent,
          'text',
          {
            x,
            y: y + used + size,
            fill: ink,
            'font-size': size,
            'font-weight': size > 16 ? 600 : 400,
          },
          line
        );
        used += size * 1.45;
      }
    }
    if (!props.collapsed)
      for (const child of block.children) {
        if (used >= height) break;
        used += blockContent(parent, child, {
          x: x + 16,
          y: y + used,
          width: Math.max(1, width - 16),
          height: height - used,
        });
      }
    return used;
  }
  for (const block of blocks) {
    const { x, y, w: width, h: height, id } = block;
    const box = { x, y, width, height };
    if (width <= 0 || height <= 0) continue;
    const props = block.props as Record<string, unknown>;
    const frame = block.flavour === 'affine:frame';
    include(x, y - (frame ? 28 : 0));
    include(x + width, y + height);
    const isNote = block.flavour === 'affine:note';
    // Unopened notes can grow when a linked view is measured. Defer the
    // bottom-edge check until we know the actual exported height.
    if (
      !visible({ ...box, y: y - 28, height: height + 28 }) &&
      !(
        isNote &&
        crop &&
        y + height < crop.y &&
        x <= crop.x + crop.width &&
        x + width >= crop.x
      )
    )
      continue;
    const warningStart = warnings.length;
    const imageStart = images.length;
    if (frame) {
      append(frameLayer, 'rect', {
        ...box,
        stroke: '#a4afbf',
        fill: color(props.background, 'none'),
        rx: 5,
      });
      append(
        frameLayer,
        'text',
        { x, y: y - 9, 'font-size': 15, fill: ink },
        block instanceof FrameBlockModel
          ? block.displayTitle
          : String(props.title ?? '')
      );
      continue;
    }
    const group = append(content, 'g', { 'data-element-id': id });
    if (!isNote) {
      blockContent(group, block, box);
      continue;
    }
    const style = (
      props.edgeless as {
        style?: {
          borderSize: number;
          borderStyle: string;
          borderRadius: number;
        };
      }
    )?.style;
    const paper = append(group, 'rect', {
      ...box,
      fill: color(props.background, '#ffffff'),
      rx: style?.borderRadius ?? 8,
      stroke: style?.borderStyle === 'none' ? 'none' : '#bdc9d8',
      'stroke-width': style?.borderSize ?? 1,
    });
    const note = append(group, 'svg', { ...box, overflow: 'hidden' });
    // On a never-opened page the stored note can still have its initial
    // minimum height. Measure the contents without resizing the actual note.
    const collapsed = (props.edgeless as { collapse?: boolean })?.collapse;
    const limit = collapsed ? height : Math.max(height, 100000);
    let cursor = 12;
    for (const child of block.children) {
      if (cursor >= limit) {
        if (!collapsed)
          warnings.push({ elementId: id, code: 'NOTE_TRUNCATED' });
        break;
      }
      const available = limit - cursor;
      const h =
        child.flavour === chartBlockFlavour || child.flavour === 'affine:image'
          ? Math.min(available, Math.max(72, width * 0.6))
          : available;
      cursor +=
        blockContent(note, child, {
          x: 16,
          y: cursor,
          width: Math.max(1, width - 32),
          height: h,
        }) + 4;
    }
    const expanded = collapsed
      ? height
      : Math.max(height, Math.ceil(cursor + 12));
    if (!visible({ ...box, height: expanded })) {
      group.remove();
      warnings.length = warningStart;
      images.length = imageStart;
      continue;
    }
    if (expanded > height) {
      paper.setAttribute('height', String(expanded));
      note.setAttribute('height', String(expanded));
      include(x + width, y + expanded);
    }
  }
  for (const el of surface.elementModels) {
    if (el instanceof GroupElementModel) {
      const title = el.displayTitle;
      const { x, y, w } = el;
      if (title && [x, y, w].every(Number.isFinite)) {
        const width = Math.min(480, Math.max(80, w));
        const labelBox = { x, y: y - 24, width, height: 24 };
        if (visible(labelBox)) {
          include(x, y - 24);
          include(x + width, y);
          append(
            shapes,
            'text',
            {
              x,
              y: y - 6,
              'font-size': 14,
              'font-weight': 600,
              fill: ink,
              'data-element-id': el.id,
            },
            title.slice(0, Math.floor(width / 7))
          );
        }
      }
      continue;
    }
    if (el.type === 'connector' || el.type === 'group') continue;
    const box = { x: el.x, y: el.y, width: el.w, height: el.h };
    const { x, y, width: w, height: h } = box;
    const [cx, cy] = at(box, [0.5, 0.5]);
    const angle = (el.rotate * Math.PI) / 180;
    const dx =
      (Math.abs(Math.cos(angle) * w) + Math.abs(Math.sin(angle) * h)) / 2;
    const dy =
      (Math.abs(Math.sin(angle) * w) + Math.abs(Math.cos(angle) * h)) / 2;
    include(cx - dx, cy - dy);
    include(cx + dx, cy + dy);
    if (
      !visible({
        x: cx - dx - 12,
        y: cy - dy - 12,
        width: dx * 2 + 24,
        height: dy * 2 + 24,
      })
    )
      continue;
    const group = append(shapes, 'g', {
      'data-element-id': el.id,
      transform: 'rotate(' + el.rotate + ' ' + cx + ' ' + cy + ')',
    });
    const get = (k: string) => el.yMap.get(k);
    if (el instanceof BrushElementModel) {
      append(group, 'path', {
        d: el.commands,
        transform: 'translate(' + x + ' ' + y + ')',
        fill: color(el.color, ink),
        'fill-opacity': inkOpacity(el.inkStyle),
      });
      continue;
    }
    if (el instanceof ShapeElementModel) {
      const style = {
        fill: !el.displayFilled
          ? 'none'
          : color(el.displayFillColor, '#f1f5fb'),
        stroke:
          get('strokeStyle') === 'none'
            ? 'none'
            : color(el.displayStrokeColor, '#495565'),
        'stroke-width': el.displayStrokeWidth,
        'stroke-dasharray': get('strokeStyle') === 'dash' ? '8 5' : 'none',
      };
      const shape = get('shapeType');
      if (shape === 'ellipse')
        append(group, 'ellipse', { cx, cy, rx: w / 2, ry: h / 2, ...style });
      else if (shape === 'diamond' || shape === 'triangle')
        append(group, 'polygon', {
          points: [
            [cx, y],
            [x + w, shape === 'diamond' ? cy : y + h],
            ...(shape === 'diamond' ? [[cx, y + h]] : []),
            [x, shape === 'diamond' ? cy : y + h],
          ].join(' '),
          ...style,
        });
      else
        append(group, 'rect', {
          ...box,
          rx: Math.min(w, h) * Number(get('radius') ?? 0),
          ...style,
        });
    } else if (el.type !== 'text')
      warnings.push({ elementId: el.id, code: 'SIMPLIFIED_ELEMENT' });
    const size = Number(get('fontSize') ?? 16);
    const text = lines(
      String(
        el instanceof ShapeElementModel
          ? (el.liveLabel ?? get('text') ?? '')
          : (get('text') ?? '')
      ),
      size,
      Math.max(w - 8, 1)
    );
    for (const [i, line] of text.entries()) {
      if (!line) continue;
      const ty = cy + (i - (text.length - 1) / 2) * size * 1.2;
      include(cx, ty, size / 2);
      append(
        group,
        'text',
        {
          x: cx,
          y: ty,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': size,
          fill: color(get('color'), ink),
        },
        line
      );
    }
  }
  const connectorPaths = surface.elementModels
    .filter(
      (el): el is ConnectorElementModel => el instanceof ConnectorElementModel
    )
    .map(el => ({
      model: el,
      path:
        el.absolutePath.length > 1
          ? el.absolutePath
          : ConnectorPathGenerator.computePath(
              el,
              id => surface.getElementById(id) ?? blockIndex.get(id) ?? null
            ),
    }));
  for (const { model: el, path } of connectorPaths) {
    if (path.length < 2) {
      warnings.push({ elementId: el.id, code: 'MISSING_ENDPOINT' });
      continue;
    }
    const label =
      el.liveLabel !== undefined || el.labelDisplay ? el.displayLabelText : '';
    const [labelWidth, labelHeight] = label ? el.labelSize : [0, 0];
    const curve =
      el.mode === ConnectorMode.Curve ? getBezierParameters(path) : null;
    const points = (curve ?? path).map(p => [p[0], p[1]]);
    const last = points.length - 1;
    const len = el.arrowSize ?? el.displayStrokeWidth * 7.5;
    for (const [x, y] of points) include(x, y);
    if (crop) {
      // A viewBox clips pixels only. Drop unrelated paths and their text from
      // the file itself, including on very wide diagrams.
      const pad = Math.max(
        2 * len,
        el.displayStrokeWidth,
        labelWidth,
        labelHeight
      );
      if (
        points.every(([x]) => x + pad < crop.x) ||
        points.every(([x]) => x - pad > crop.x + crop.width) ||
        points.every(([, y]) => y + pad < crop.y) ||
        points.every(([, y]) => y - pad > crop.y + crop.height)
      )
        continue;
    }
    const stroke = color(el.displayStroke, '#475569');
    const group = append(edges, 'g', { 'data-element-id': el.id });
    const style = {
      stroke,
      fill: 'none',
      'stroke-width': el.displayStrokeWidth,
      'stroke-linejoin': 'round',
    };
    append(group, 'path', {
      d:
        !curve && (el.cornerRadius || el.jumpRadius)
          ? roundedPolylinePath(
              points,
              el.mode === ConnectorMode.Orthogonal ? (el.cornerRadius ?? 0) : 0,
              connectorCrossingPaths(el, points, connectorPaths, true),
              el.jumpRadius
            )
          : 'M ' +
            points[0] +
            (curve ? ' C ' : ' L ') +
            points.slice(1).join(' '),
      ...style,
      'stroke-dasharray': el.dotted
        ? `1 ${Math.max(4, el.displayStrokeWidth * 2)}`
        : el.strokeStyle === 'dash'
          ? '12 12'
          : 'none',
    });
    for (const [end, prev, kind] of [
      [0, 1, el.frontEndpointStyle],
      [last, last - 1, el.rearEndpointStyle],
    ] as const) {
      if (kind === PointStyle.None) continue;
      const [x, y] = points[end],
        [a, b] = points[prev];
      const r = Math.atan2(b - y, a - x);
      const tip = (angle: number) => [
        x + len * Math.cos(angle),
        y + len * Math.sin(angle),
      ];
      include(x, y, len);
      if (kind === PointStyle.Circle)
        append(group, 'circle', { cx: x, cy: y, r: len / 3, fill: stroke });
      else
        append(group, kind === PointStyle.Arrow ? 'polyline' : 'polygon', {
          ...style,
          fill: kind === PointStyle.Arrow ? 'none' : stroke,
          points: [
            tip(r - 0.44),
            [x, y],
            tip(r + 0.44),
            ...(kind === PointStyle.Diamond
              ? [[x + len * 1.7 * Math.cos(r), y + len * 1.7 * Math.sin(r)]]
              : []),
          ].join(' '),
        });
    }
    if (!label) continue;
    const distance = el.labelOffset?.distance ?? 0.5;
    const center = curve
      ? getBezierPoint(curve, distance)
      : Polyline.pointAt(path, distance);
    if (!center) continue;
    const [cx, cy] = center;
    const width = labelWidth,
      height = labelHeight;
    if (!visible({ x: cx - width / 2, y: cy - height / 2, width, height }))
      continue;
    include(cx - width / 2, cy - height / 2);
    include(cx + width / 2, cy + height / 2);
    append(group, 'rect', {
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
      rx: 4,
      fill: '#fff',
    });
    const wrapped =
      el.liveLabel !== undefined
        ? lines(label, 16, Math.max(1, width - 12))
        : [label];
    const maxLines = Math.max(1, Math.floor((height - 8) / 18));
    const shown = wrapped.slice(0, maxLines);
    if (wrapped.length > shown.length)
      shown[shown.length - 1] =
        (shown[shown.length - 1] ?? '').slice(0, -1) + '…';
    for (const [index, text] of shown.entries())
      append(
        group,
        'text',
        {
          x: cx,
          y: cy + (index - (shown.length - 1) / 2) * 18,
          fill: ink,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': 16,
        },
        text
      );
  }
  if (store.spaceDoc.share.has(spreadsheetKey)) {
    const map = spreadsheetMap(store.spaceDoc);
    const sheet = parsePlacement(map.get('canvasPlacement'), 300, 180);
    if (sheet && visible(sheet)) {
      include(sheet.x, sheet.y);
      include(sheet.x + sheet.width, sheet.y + sheet.height);
      drawSheet(svg, map, sheet);
    }
    const calculate = calculateSheet(map);
    for (const { chart, key } of chartsIn(map)) {
      const rect = parsePlacement(map.get('canvas:' + key), 240, 160);
      if (!rect || !visible(rect)) continue;
      include(rect.x, rect.y);
      include(rect.x + rect.width, rect.y + rect.height);
      const chartSvg = renderChart(chartSnapshot(chart, calculate));
      for (const [k, v] of Object.entries(rect))
        chartSvg.setAttribute(k, String(v));
      svg.append(chartSvg);
    }
  }
  if (!Number.isFinite(left) && !crop)
    throw new McpError('No visible items to export.', 'EMPTY_CANVAS');
  const bounds = crop ?? {
    x: left - 24,
    y: top - 24,
    width: right - left + 48,
    height: bottom - top + 48,
  };
  return { svg, bounds, warnings, images };
}
