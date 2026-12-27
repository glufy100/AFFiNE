import type { ImageBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  assertVisible,
  checkRevision,
  McpError,
} from './access';
import {
  type CanvasWarning,
  type RasterSlot,
  vectorDiagram,
} from './canvas-vector';
import { encoded } from './office';
import { revisionOf } from './revision';

function timeout<T>(promise: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new McpError(
            'Canvas rendering timed out. Retry or select a smaller area.',
            'CANVAS_TIMEOUT'
          )
        ),
      ms
    );
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

// Only the PNG pipeline may draw bitmap originals. An SVG never contains a
// screenshot, data URL, external link or arbitrary HTML from the document.
async function imageData(store: Store, slot: RasterSlot) {
  const block = store.getModelById(slot.id) as ImageBlockModel | null;
  if (block?.flavour !== 'affine:image' || block.props.sourceId !== slot.source)
    return;
  const blob = await store.blobSync.get(slot.source);
  if (
    !blob ||
    block !== store.getModelById(slot.id) ||
    block.props.sourceId !== slot.source ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) ||
    blob.size > 4 * 1024 * 1024
  )
    return;
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function prepareImages(
  store: Store,
  images: RasterSlot[],
  warnings: CanvasWarning[],
  vector: boolean
) {
  const sources = new Map<string, Promise<string | undefined>>();
  for (const slot of images) {
    if (!vector && sources.size < 12)
      sources.set(
        slot.id,
        timeout(imageData(store, slot), 2000).catch(() => undefined)
      );
  }
  for (const slot of images) {
    const src = await sources.get(slot.id);
    if (!src) {
      warnings.push({
        elementId: slot.id,
        code: vector ? 'BITMAP_PLACEHOLDER' : 'IMAGE_UNAVAILABLE',
      });
      continue;
    }
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    for (const [key, value] of Object.entries(slot.box))
      el.setAttribute(key, String(value));
    el.setAttribute('href', src);
    slot.placeholder.replaceWith(el);
  }
}

// Only rasterize at the size the client actually needs. In particular a
// 50,000-unit SVG does not require a 50,000-pixel canvas just to preview it.
async function raster(svg: SVGSVGElement, width: number, height: number) {
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  const xml = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await timeout(img.decode(), 4000);
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx)
      throw new McpError('Cannot allocate export image.', 'CANVAS_ALLOCATION');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function sample(source: HTMLCanvasElement, factor: number) {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.floor(source.width * factor));
  out.height = Math.max(1, Math.floor(source.height * factor));
  const ctx = out.getContext('2d');
  if (!ctx) throw new McpError('Preview unavailable.', 'CANVAS_ALLOCATION');
  ctx.drawImage(source, 0, 0, out.width, out.height);
  return out;
}

function png(canvas: HTMLCanvasElement) {
  const data = canvas.toDataURL('image/png').split(',')[1];
  if (!data)
    throw new McpError('Could not encode the canvas.', 'CANVAS_ENCODE');
  return data;
}

async function render(
  access: Access,
  store: Store,
  args: Args<'export_canvas'>
) {
  const revision = revisionOf(store.spaceDoc);
  const {
    svg,
    bounds: area,
    warnings,
    images,
  } = vectorDiagram(store, args.bounds);
  const { x, y, width, height } = area;
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    throw new McpError('Invalid export area.', 'INVALID_BOUNDS');
  const vector = args.format === 'svg';
  if (images.length) await prepareImages(store, images, warnings, vector);
  access.check();
  svg.setAttribute('viewBox', [x, y, width, height].join(' '));
  const scale = args.scale ?? 1;
  let data: string | undefined;
  if (vector && !args.imageOnly) {
    svg.setAttribute('width', String(Math.ceil(width * scale)));
    svg.setAttribute('height', String(Math.ceil(height * scale)));
    data = encoded(
      new TextEncoder().encode(new XMLSerializer().serializeToString(svg))
    );
  }
  const previewOnly = vector || args.imageOnly;
  const longest = Math.max(width, height);
  const fit = previewOnly
    ? 1280 / longest
    : Math.min(8192 / longest, Math.sqrt(16_000_000 / (width * height)));
  const factor = Math.min(scale, fit);
  let canvas = await raster(
    svg,
    Math.max(1, Math.floor(width * factor)),
    Math.max(1, Math.floor(height * factor))
  );
  let image = png(canvas);
  // Keep the response below the local transport limit, including the preview.
  // Reduce resolution, never silently crop a full export.
  if (!previewOnly) {
    while (image.length > 3_000_000) {
      canvas = sample(canvas, 0.75);
      image = png(canvas);
    }
    data = image;
  }
  const rasterSize = { width: canvas.width, height: canvas.height };
  const maxSide = Math.max(canvas.width, canvas.height);
  if (maxSide > 1280) {
    canvas = sample(canvas, 1280 / maxSide);
    image = png(canvas);
  }
  while (image.length > 650000) {
    canvas = sample(canvas, 0.65);
    image = png(canvas);
  }
  assertVisible(access, store.id);
  if (!(await access.guard.can('Doc_Read', store.id)))
    throw new McpError('Access revoked.', 'FORBIDDEN');
  assertVisible(access, store.id);
  checkRevision(store, revision);
  access.setImage?.(image);
  return {
    area,
    embeddedRaster: false,
    data,
    mime: vector ? 'image/svg+xml' : 'image/png',
    ...(vector && !args.imageOnly
      ? { width: Math.ceil(width * scale), height: Math.ceil(height * scale) }
      : rasterSize),
    previewSize: { width: canvas.width, height: canvas.height },
    warnings: warnings.slice(0, 100),
    warningCount: warnings.length,
  };
}

export async function exportCanvas(
  access: Access,
  store: Store,
  args: Args<'export_canvas'>
) {
  try {
    return await render(access, store, args);
  } catch (error) {
    if (error instanceof McpError) throw error;
    throw new McpError(
      'Could not render the diagram. Retry or specify bounds.',
      'CANVAS_RENDER'
    );
  }
}
