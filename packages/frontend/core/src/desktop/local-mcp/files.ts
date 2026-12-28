import { PDFRenderer } from '@affine/core/modules/pdf/renderer';
import type {
  AttachmentBlockModel,
  ImageBlockModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { firstValueFrom, timeout } from 'rxjs';

import {
  type Access,
  assertWritableNow,
  type Call,
  container,
  McpError,
  pageOf,
  requireBlock,
} from './access';

type FileModel = AttachmentBlockModel | ImageBlockModel;
const fileTypes = ['affine:image', 'affine:attachment'];
function describe(block: FileModel) {
  const p = block.props;
  return {
    blockId: block.id,
    name: 'name' in p ? p.name : p.caption,
    size: p.size,
    mime: 'type' in p ? p.type : 'image',
    caption: p.caption,
  };
}

function preview(bitmap: ImageBitmap, access: Access) {
  try {
    access.check();
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new McpError('Preview unavailable.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    access.setImage?.(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    return { width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

async function pdfPage(blob: Blob, page: number, access: Access) {
  if (blob.size > 64 * 1024 * 1024)
    throw new McpError('PDF exceeds the preview limit.');
  const renderer = new PDFRenderer();
  try {
    const meta = await firstValueFrom(
      renderer
        .ob$('open', { data: await blob.arrayBuffer() })
        .pipe(timeout(10000))
    );
    const size = meta.pageSizes[page - 1];
    if (!size || !size.width || !size.height)
      throw new McpError('Invalid PDF page number.');
    access.check();
    const scale = 1600 / Math.max(size.width, size.height);
    const { bitmap } = await firstValueFrom(
      renderer
        .ob$('render', { pageNum: page - 1, ...size, scale })
        .pipe(timeout(7500))
    );
    return { page, pageCount: meta.pageCount, ...preview(bitmap, access) };
  } finally {
    renderer.destroy();
  }
}

async function attach(access: Access, store: Store, call: Call<'attach_file'>) {
  const { name, mime, data, image, parentId } = call.args;
  if (!(await access.guard.can('Workspace_Blobs_Upload')))
    throw new McpError('File uploads are disabled.');
  if (name === '.' || name === '..') throw new McpError('Invalid file name.');
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  if (bytes.length > 2097152) throw new McpError('File limit is 2 MiB.');
  const blob = new Blob([bytes], { type: mime });
  if (image) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime))
      throw new McpError('Use PNG, JPEG or WebP.');
    const bitmap = await createImageBitmap(blob);
    bitmap.close();
  }
  assertWritableNow(access, store);
  if (access.guard.can$('Workspace_Blobs_Upload').value !== true)
    throw new McpError('File uploads are disabled.', 'FORBIDDEN');
  container(store, parentId);
  const sourceId = await store.blobSync.set(blob);
  if (
    !sourceId ||
    store.readonly ||
    !(await access.guard.can('Doc_Update', store.id)) ||
    !access.docs.list.nonTrashDocsIds$.value.includes(store.id)
  )
    throw new McpError('Cannot attach this file.');
  assertWritableNow(access, store);
  if (access.guard.can$('Workspace_Blobs_Upload').value !== true)
    throw new McpError('File uploads are disabled.', 'FORBIDDEN');
  const parent = container(store, parentId);
  const props = { sourceId, size: blob.size };
  const blockId = image
    ? store.addBlock('affine:image', { ...props, caption: name }, parent)
    : store.addBlock(
        'affine:attachment',
        { ...props, name, type: mime },
        parent
      );
  return { blockId, name, size: blob.size };
}

export async function fileTool(
  access: Access,
  store: Store,
  call: Call<'list_attachments' | 'read_attachment' | 'attach_file'>
) {
  if (call.name === 'list_attachments') {
    const page = pageOf(
      store.getModelsByFlavour(fileTypes) as FileModel[],
      call.args.offset
    );
    return { ...page, results: page.results.map(describe) };
  }
  if (call.name === 'attach_file') return attach(access, store, call);
  const { blockId, offset = 0, raw, page = 1 } = call.args;
  // Resolve blob IDs only from actual attachments on the authorized page.
  const block = requireBlock(store, blockId) as FileModel;
  if (!fileTypes.includes(block.flavour) || !block.props.sourceId)
    throw new McpError('Select an attachment on this page.');
  const sourceId = block.props.sourceId;
  const blob = await store.blobSync.get(sourceId);
  if (
    !blob ||
    block.props.sourceId !== sourceId ||
    store.getModelById(blockId) !== block
  )
    throw new McpError('Attachment unavailable.');
  access.check();
  const info = describe(block);
  const mime = info.mime || blob.type;
  if (raw) {
    const bytes = new Uint8Array(
      await blob.slice(offset, offset + 24000).arrayBuffer()
    );
    return {
      ...info,
      data: btoa(String.fromCharCode(...bytes)),
      nextOffset:
        offset + bytes.length < blob.size ? offset + bytes.length : null,
    };
  }
  if (mime === 'application/pdf' || info.name?.toLowerCase().endsWith('.pdf'))
    return { ...info, ...(await pdfPage(blob, page, access)) };
  if (mime.startsWith('image')) {
    if (blob.size > 32 * 1024 * 1024)
      throw new McpError('Image exceeds the preview limit.');
    return { ...info, ...preview(await createImageBitmap(blob), access) };
  }
  if (
    blob.size > 8 * 1024 * 1024 ||
    !(
      mime.startsWith('text/') ||
      mime === 'application/json' ||
      /\.(txt|csv|json|md)$/i.test(info.name ?? '')
    )
  )
    throw new McpError('Read this file as raw chunks.');
  const text = await blob.text();
  return {
    ...info,
    text: text.slice(offset, offset + 16000),
    nextOffset: offset + 16000 < text.length ? offset + 16000 : null,
  };
}
