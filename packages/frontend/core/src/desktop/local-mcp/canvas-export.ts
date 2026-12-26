import {
  CanvasRenderer,
  ExportManager,
  type SurfaceBlockComponent,
} from '@blocksuite/affine/blocks/surface';
import { ConnectorElementModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { GfxControllerIdentifier } from '@blocksuite/std/gfx';

import { type Args, McpError } from './access';
import { surfaceOf } from './canvas';
import { at, type Box } from './layout';
import { encoded } from './office';

const ns = 'http://www.w3.org/2000/svg';
function validate(b: Box, scale: number) {
  if (
    ![b.x, b.y, b.width, b.height, scale].every(Number.isFinite) ||
    b.width <= 0 ||
    b.height <= 0 ||
    Math.max(b.width, b.height) * scale > 8192 ||
    b.width * b.height * scale * scale > 16000000
  )
    throw new McpError('Choose a smaller export area.');
}
function vectorDiagram(store: Store) {
  const svg = document.createElementNS(ns, 'svg');
  const surface = surfaceOf(store);
  const nodes = new Map<string, Box>();
  const unsupported: string[] = [];
  function append(
    tag: string,
    attrs: Record<string, string | number>,
    text?: string
  ) {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (text) el.textContent = text;
    svg.append(el);
    return el;
  }
  const color = (x: unknown, fallback: string) =>
    typeof x === 'string' && /^#[a-f0-9]{3,8}$/i.test(x) ? x : fallback;
  const points: number[][] = [];
  for (const el of surface.elementModels) {
    if (el.type === 'connector' || el.type === 'group') continue;
    const box = { x: el.x, y: el.y, width: el.w, height: el.h };
    nodes.set(el.id, box);
    const get = (k: string) => el.yMap.get(k);
    const { x, y, width: w, height: h } = box;
    const [cx, cy] = at(box, [0.5, 0.5]);
    const angle = (el.rotate * Math.PI) / 180;
    const dx =
      (Math.abs(Math.cos(angle) * w) + Math.abs(Math.sin(angle) * h)) / 2;
    const dy =
      (Math.abs(Math.sin(angle) * w) + Math.abs(Math.cos(angle) * h)) / 2;
    points.push([cx - dx, cy - dy], [cx + dx, cy + dy]);
    const transform = 'rotate(' + el.rotate + ' ' + cx + ' ' + cy + ')';
    const style = {
      transform,
      fill:
        get('filled') === false ? 'none' : color(get('fillColor'), '#f1f5fb'),
      stroke:
        get('strokeStyle') === 'none'
          ? 'none'
          : color(get('strokeColor'), '#495565'),
      'stroke-width': Number(get('strokeWidth') ?? 2),
      'stroke-dasharray': get('strokeStyle') === 'dash' ? '8 5' : 'none',
    };
    if (el.type === 'brush') {
      append('polyline', {
        points: ((get('points') ?? []) as number[][])
          .map(([a, b]: number[]) => [a + x, b + y].join(','))
          .join(' '),
        fill: 'none',
        stroke: color(get('color'), '#222222'),
        'stroke-width': Number(get('lineWidth') ?? 2),
      });
      continue;
    }
    if (el.type === 'shape') {
      const shape = get('shapeType');
      if (shape === 'ellipse')
        append('ellipse', { cx, cy, rx: w / 2, ry: h / 2, ...style });
      else if (shape === 'diamond' || shape === 'triangle')
        append('polygon', {
          points: [
            [cx, y],
            [x + w, shape === 'diamond' ? cy : y + h],
            ...(shape === 'diamond' ? [[cx, y + h]] : []),
            [x, shape === 'diamond' ? cy : y + h],
          ].join(' '),
          ...style,
        });
      else
        append('rect', {
          ...box,
          rx: Math.min(w, h) * Number(get('radius') ?? 0),
          ...style,
        });
    } else if (el.type !== 'text') {
      unsupported.push(el.id);
      continue;
    }
    const lines = String(get('text') ?? '').split('\n'),
      size = Number(get('fontSize') ?? 16);
    lines.forEach((line, i) =>
      append(
        'text',
        {
          transform,
          x: cx,
          y: cy + (i - (lines.length - 1) / 2) * size * 1.2,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
          'font-size': size,
          fill: color(get('color'), '#212936'),
        },
        line
      )
    );
  }
  for (const el of surface.elementModels) {
    if (!(el instanceof ConnectorElementModel)) continue;
    const a = nodes.get(el.source.id ?? ''),
      b = nodes.get(el.target.id ?? '');
    const path =
      el.absolutePath.length > 1
        ? el.absolutePath.map(p => [p[0], p[1]])
        : a && b
          ? [
              at(a, el.source.position ?? [1, 0.5]),
              ...(el.waypoints ?? []),
              at(b, el.target.position ?? [0, 0.5]),
            ]
          : [];
    if (path.length < 2) {
      unsupported.push(el.id);
      continue;
    }
    points.push(...path);
    const stroke = color(el.stroke, '#475569');
    const style = { stroke, fill: 'none', 'stroke-width': el.strokeWidth };
    append('polyline', { points: path.join(' '), ...style });
    for (const [end, prev, styleName] of [
      [0, 1, el.frontEndpointStyle],
      [path.length - 1, path.length - 2, el.rearEndpointStyle],
    ] as const) {
      if (styleName === 'None') continue;
      const [x, y] = path[end],
        [a, b] = path[prev],
        r = Math.atan2(b - y, a - x),
        len = el.arrowSize ?? el.strokeWidth * 7.5;
      const tip = (angle: number) => [
        x + len * Math.cos(angle),
        y + len * Math.sin(angle),
      ];
      append('polyline', {
        points: [tip(r - 0.44), [x, y], tip(r + 0.44)].join(' '),
        ...style,
      });
    }
    const i = Math.floor(path.length / 2);
    if (el.text?.length)
      append(
        'text',
        {
          x: (path[i][0] + path[i - 1][0]) / 2,
          y: (path[i][1] + path[i - 1][1]) / 2 - 6,
          'text-anchor': 'middle',
          fill: stroke,
        },
        el.text.toString()
      );
  }
  const xs = points.map(p => p[0]),
    ys = points.map(p => p[1]);
  const x = Math.min(...xs) - 36,
    y = Math.min(...ys) - 36;
  return {
    svg,
    unsupported,
    bounds: {
      x,
      y,
      width: Math.max(...xs) + 36 - x,
      height: Math.max(...ys) + 36 - y,
    },
  };
}

export async function exportCanvas(store: Store, args: Args<'export_canvas'>) {
  const { svg, unsupported, bounds } = vectorDiagram(store);
  const scale = args.scale ?? 1;
  // Only borrow a renderer for this exact Y.Doc. IDs alone can collide between workspaces.
  const host = [...document.querySelectorAll('editor-host')].find(
    h =>
      h.store?.spaceDoc === store.spaceDoc &&
      h.querySelector('affine-edgeless-root')
  );
  const gfx = host?.std.get(GfxControllerIdentifier);
  const renderer = (gfx?.surfaceComponent as SurfaceBlockComponent | undefined)
    ?.renderer;
  const mixed =
    surfaceOf(store).children.length > 0 ||
    store
      .getModelsByFlavour(['affine:note'])
      .some(m =>
        m.children.some(n => n.text?.length || n.flavour !== 'affine:paragraph')
      ) ||
    unsupported.length > 0;
  const native =
    host &&
    gfx &&
    renderer instanceof CanvasRenderer &&
    (mixed || args.format === 'png');
  if (!native && mixed)
    throw new McpError(
      'Open this document in Edgeless to render blocks, images and notes.'
    );
  const ext = gfx?.elementsBound;
  const area =
    args.bounds ??
    (native && ext
      ? { x: ext.x - 24, y: ext.y - 24, width: ext.w + 48, height: ext.h + 48 }
      : bounds);
  validate(area, scale);
  const { x, y, width, height } = area;
  const output = document.createElement('canvas');
  output.width = Math.ceil(width * scale);
  output.height = Math.ceil(height * scale);
  svg.setAttribute('width', String(output.width));
  svg.setAttribute('height', String(output.height));
  svg.setAttribute('viewBox', [x, y, width, height].join(' '));
  svg.setAttribute('font-family', 'sans-serif');
  const ctx = output.getContext('2d');
  if (!ctx) throw new McpError('Cannot allocate export image.');
  if (native) {
    validate(
      { ...area, width: width + 100, height: height + 100 },
      window.devicePixelRatio
    );
    const image = await host.std
      .get(ExportManager)
      .edgelessToCanvas(renderer, { x, y, w: width, h: height }, gfx);
    if (!image) throw new McpError('Canvas is not ready.');
    const dpr = window.devicePixelRatio;
    ctx.drawImage(
      image,
      50 * dpr,
      50 * dpr,
      width * dpr,
      height * dpr,
      0,
      0,
      output.width,
      output.height
    );
    if (args.format === 'svg') {
      const embedded = document.createElementNS(ns, 'image');
      for (const [k, v] of Object.entries(area))
        embedded.setAttribute(k, String(v));
      embedded.setAttribute('href', output.toDataURL());
      svg.replaceChildren(embedded);
    }
  }
  const xml = new XMLSerializer().serializeToString(svg);
  if (args.format === 'svg')
    return {
      data: encoded(new TextEncoder().encode(xml)),
      mime: 'image/svg+xml',
      area,
      embeddedRaster: !!native,
    };
  if (!native) {
    const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      ctx.drawImage(img, 0, 0);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const blob = await new Promise<Blob | null>(resolve =>
    output.toBlob(resolve)
  );
  if (!blob) throw new McpError('Unable to render canvas.');
  return {
    data: encoded(new Uint8Array(await blob.arrayBuffer())),
    mime: 'image/png',
    area,
  };
}
