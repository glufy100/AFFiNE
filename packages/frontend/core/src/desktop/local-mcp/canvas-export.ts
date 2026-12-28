import {
  linkedDataFlavour,
  type LinkedDataModel,
} from '@affine/core/blocksuite/linked-data/model';
import { observeSource } from '@affine/core/blocksuite/linked-data/source';
import type { ImageBlockModel } from '@blocksuite/affine/model';
import { NoteDisplayMode } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { GfxBlockElementModel } from '@blocksuite/std/gfx';
import { Subscription } from 'rxjs';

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

// Local compatible bitmaps only. SVG embedding requires an explicit option and
// is size-bounded; never fetch external URLs or insert arbitrary HTML.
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
  vector: boolean,
  embedImages = false
) {
  const sources = new Map<string, Promise<string | undefined>>();
  for (const slot of images) {
    if ((!vector || embedImages) && sources.size < 12)
      sources.set(
        slot.id,
        timeout(imageData(store, slot), 2000).catch(() => undefined)
      );
  }
  let embedded = 0,
    bytes = 0;
  for (const slot of images) {
    const src = await sources.get(slot.id);
    if (!src) {
      warnings.push({
        elementId: slot.id,
        code: vector ? 'BITMAP_PLACEHOLDER' : 'IMAGE_UNAVAILABLE',
      });
      continue;
    }
    if (vector && bytes + src.length > 1_500_000) {
      warnings.push({ elementId: slot.id, code: 'BITMAP_SIZE_LIMIT' });
      continue;
    }
    bytes += src.length;
    embedded++;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    for (const [key, value] of Object.entries(slot.box))
      el.setAttribute(key, String(value));
    el.setAttribute('href', src);
    slot.placeholder.replaceWith(el);
  }
  return embedded;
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

// Retain each source once, only while this export is running. The same
// subscription as the editor drops its store on trash or permission changes.
async function openViewSources(
  access: Access,
  store: Store,
  args: Args<'export_canvas'>,
  subscriptions: Subscription
) {
  const sources = new Map([[store.id, store]]);
  const ids = new Set<string>();
  for (const model of store.getModelsByFlavour([linkedDataFlavour])) {
    const { source } = (model as LinkedDataModel).props;
    if (
      !source ||
      source.workspaceId !== store.workspace.id ||
      source.docId === store.id
    )
      continue;
    const note =
      model.parent?.flavour === 'affine:column'
        ? model.parent.parent?.parent
        : model.parent;
    if (
      !(note instanceof GfxBlockElementModel) ||
      note.flavour !== 'affine:note' ||
      ('displayMode' in note.props &&
        note.props.displayMode === NoteDisplayMode.DocOnly)
    )
      continue;
    const area = args.bounds;
    if (
      area &&
      (note.x + note.w < area.x ||
        note.x > area.x + area.width ||
        note.y > area.y + area.height)
    )
      continue;
    ids.add(source.docId);
  }
  if (ids.size > 16)
    throw new McpError(
      'Select a smaller area with at most 16 linked pages.',
      'CANVAS_LIMIT'
    );
  const current = new Map<string, Store>();
  await Promise.all(
    [...ids].map(async id => {
      const ready = new Promise<void>(resolve => {
        subscriptions.add(
          observeSource(access, id).subscribe({
            next(state) {
              if (state.status === 'ready') current.set(id, state.store);
              else current.delete(id);
              if (state.status !== 'loading') resolve();
            },
            error() {
              current.delete(id);
              resolve();
            },
          })
        );
      });
      // A missing or offline page should not prevent exporting other items.
      await timeout(ready, 2500).catch(() => undefined);
      access.check();
      const page = current.get(id);
      if (page && page.id === id && page.workspace.id === store.workspace.id)
        sources.set(id, page);
    })
  );
  const revisions = new Map(
    [...sources].map(([id, page]) => [id, revisionOf(page.spaceDoc)])
  );
  function verify() {
    for (const [id, page] of sources) {
      if (page === store) continue;
      assertVisible(access, id);
      if (current.get(id) !== page || !access.guard.can$('Doc_Read', id).value)
        throw new McpError(
          'Linked page access changed during export.',
          'FORBIDDEN'
        );
      checkRevision(page, revisions.get(id));
    }
  }
  verify();
  return { sources, verify };
}

async function render(
  access: Access,
  store: Store,
  args: Args<'export_canvas'>,
  subscriptions: Subscription
) {
  const revision = revisionOf(store.spaceDoc);
  const { sources, verify } = await openViewSources(
    access,
    store,
    args,
    subscriptions
  );
  checkRevision(store, revision);
  const {
    svg,
    bounds: area,
    warnings,
    images,
  } = vectorDiagram(store, args.bounds, sources);
  const { x, y, width, height } = area;
  if (
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  )
    throw new McpError('Invalid export area.', 'INVALID_BOUNDS');
  const vector = args.format === 'svg';
  const embedded = images.length
    ? await prepareImages(store, images, warnings, vector, args.embedImages)
    : 0;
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
  verify();
  for (const source of sources.keys()) {
    if (source !== store.id) access.readSources?.add(source);
  }
  access.setImage?.(image);
  return {
    area,
    embeddedRaster: vector && embedded > 0,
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
  const subscriptions = new Subscription();
  try {
    return await render(access, store, args, subscriptions);
  } catch (error) {
    if (error instanceof McpError) throw error;
    throw new McpError(
      'Could not render the diagram. Retry or specify bounds.',
      'CANVAS_RENDER'
    );
  } finally {
    subscriptions.unsubscribe();
  }
}
