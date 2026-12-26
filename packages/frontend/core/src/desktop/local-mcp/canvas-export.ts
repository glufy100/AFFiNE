import { getViewManager } from '@affine/core/blocksuite/manager/view';
import {
  CanvasRenderer,
  ExportManager,
  type SurfaceBlockComponent,
} from '@blocksuite/affine/blocks/surface';
import { ConnectorElementModel } from '@blocksuite/affine/model';
import { ViewportElementExtension } from '@blocksuite/affine/shared/services';
import { BlockStdScope, type EditorHost } from '@blocksuite/affine/std';
import type { Store } from '@blocksuite/affine/store';
import { GfxControllerIdentifier } from '@blocksuite/std/gfx';
import { nanoid } from 'nanoid';

import { type Access, type Args, assertVisible, McpError } from './access';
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

function rendererFor(host: EditorHost) {
  return (
    host.std.get(GfxControllerIdentifier).surfaceComponent as
      | SurfaceBlockComponent
      | undefined
  )?.renderer;
}

// A workspace may have several tabs, or none displaying the requested page.
// Render a private read-only view, never navigate or change the user's viewport.
async function withCanvas<T>(
  access: Access,
  store: Store,
  run: (host: EditorHost) => Promise<T>
) {
  const active = [...document.querySelectorAll('editor-host')].find(
    h =>
      h.store?.spaceDoc === store.spaceDoc &&
      h.querySelector('affine-edgeless-root') &&
      rendererFor(h) instanceof CanvasRenderer
  );
  if (active) return run(active);
  const options = { id: 'mcp-preview-' + nanoid(), readonly: true };
  const preview = store.doc.getStore(options);
  const frame = document.createElement('div');
  frame.className = 'affine-edgeless-viewport mcp-edgeless-preview';
  frame.style.cssText =
    'position:fixed;left:-20000px;top:0;width:1440px;height:960px;overflow:hidden;pointer-events:none;contain:strict;';
  frame.inert = true;
  try {
    const framework = access.services?.framework;
    const extensions = getViewManager()
      .config.init()
      .foundation(framework)
      .theme(framework)
      .database(framework)
      .linkedDoc(framework)
      .value.get('preview-edgeless');
    const host = new BlockStdScope({
      store: preview,
      extensions: [
        ...extensions,
        ViewportElementExtension('.mcp-edgeless-preview'),
      ],
    }).render();
    frame.append(host);
    document.body.append(frame);
    await host.updateComplete;
    for (let n = 0; n < 100; n++) {
      access.check();
      if (
        rendererFor(host) instanceof CanvasRenderer &&
        host.querySelector('.affine-block-children-container')
      ) {
        await document.fonts.ready;
        await new Promise(resolve => setTimeout(resolve, 100));
        return await run(host);
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw new McpError(
      'Cannot initialize a read-only Edgeless renderer.',
      'CANVAS_NOT_READY',
      { docId: store.id }
    );
  } finally {
    frame.remove();
    store.doc.removeStore(options);
  }
}

export async function exportCanvas(
  access: Access,
  store: Store,
  args: Args<'export_canvas'>
) {
  const diagram = vectorDiagram(store);
  const { unsupported } = diagram;
  const mixed =
    surfaceOf(store).children.length > 0 ||
    store
      .getModelsByFlavour(['affine:note'])
      .some(m =>
        m.children.some(n => n.text?.length || n.flavour !== 'affine:paragraph')
      ) ||
    unsupported.length > 0;
  const draw = (host?: EditorHost) => render(diagram, args, host);
  const output = mixed ? await withCanvas(access, store, draw) : await draw();
  assertVisible(access, store.id);
  if (!(await access.guard.can('Doc_Read', store.id)))
    throw new McpError('Access revoked.', 'FORBIDDEN');
  access.check();
  access.setImage?.(output.preview);
  return {
    ...output,
    preview: undefined,
    data: args.imageOnly ? undefined : output.data,
  };
}

async function render(
  { svg, bounds }: ReturnType<typeof vectorDiagram>,
  args: Args<'export_canvas'>,
  host?: EditorHost
) {
  const gfx = host?.std.get(GfxControllerIdentifier);
  const renderer = host && rendererFor(host);
  const native = host && gfx && renderer instanceof CanvasRenderer;
  const scale = args.scale ?? 1;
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
  // A transparent canvas hides dark text in clients using a dark background.
  ctx.fillStyle = host
    ? getComputedStyle(host)
        .getPropertyValue('--affine-background-primary-color')
        .trim() || '#fff'
    : '#fff';
  ctx.fillRect(0, 0, output.width, output.height);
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
  // Keep the multimodal preview bounded even for a full-size SVG.
  const png = output.toDataURL('image/png').split(',')[1];
  let preview = png;
  for (
    let size = 1280;
    preview.length > 650000 && size >= 160;
    size = Math.floor(size / 2)
  ) {
    const factor = Math.min(1, size / Math.max(output.width, output.height));
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.ceil(output.width * factor));
    small.height = Math.max(1, Math.ceil(output.height * factor));
    small.getContext('2d')?.drawImage(output, 0, 0, small.width, small.height);
    preview = small.toDataURL('image/png').split(',')[1];
  }
  const vector = args.format === 'svg';
  return {
    preview,
    embeddedRaster: vector && !!native,
    data: vector ? encoded(new TextEncoder().encode(xml)) : png,
    mime: vector ? 'image/svg+xml' : 'image/png',
    area,
  };
}
