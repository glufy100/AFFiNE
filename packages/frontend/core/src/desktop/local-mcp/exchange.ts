import {
  calculateSheet,
  coordinates,
} from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { AttachmentBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import {
  type Access,
  type Args,
  type Call,
  container,
  McpError,
} from './access';
import { editNote, walk } from './blocks';
import { fileTool } from './files';
import {
  encoded,
  exportExcel,
  importExcel,
  packWord,
  unpackWord,
} from './office';

type Line = Args<'add_blocks'>['blocks'][number];
function parseLines(lines: string[], markdown: boolean) {
  if (lines.length > 1000 || lines.some(s => s.length > 12000))
    throw new McpError('Import at most 1000 lines of 12,000 characters.');
  const blocks: Line[] = [];
  let code: Line | undefined;
  for (const text of lines) {
    if (!markdown) {
      blocks.push({ kind: 'text', text });
      continue;
    }
    if (text.startsWith('```')) {
      if (code) {
        blocks.push(code);
        code = undefined;
      } else
        code = {
          kind: 'code',
          language: text.slice(3).trim().slice(0, 48) || 'plaintext',
          text: '',
        };
      continue;
    }
    if (code) {
      code.text += (code.text ? '\n' : '') + text;
      continue;
    }
    const match =
      /^(#{1,6}|>|[-*] \[[ xX]\]|[-*]|\d+\.|---)(?:\s+|$)(.*)$/.exec(text);
    if (!match) {
      blocks.push({ kind: 'text', text });
      continue;
    }
    const [, prefix, content] = match;
    let kind: Line['kind'];
    if (prefix.startsWith('#')) kind = ('h' + prefix.length) as Line['kind'];
    else if (prefix === '>') kind = 'quote';
    else if (prefix === '---' && !content) kind = 'divider';
    else if (prefix.includes('[')) kind = 'todo';
    else if (prefix.endsWith('.')) kind = 'numbered';
    else kind = 'bulleted';
    blocks.push({ kind, text: content, checked: /\[x\]/i.test(prefix) });
  }
  if (code) throw new McpError('Close the Markdown code fence.');
  return blocks;
}

function linesOf(store: Store, markdown: boolean) {
  const lines: string[] = [];
  for (const block of walk(store)) {
    if (block.flavour === 'affine:divider') {
      lines.push('---');
      continue;
    }
    if (!block.text) continue;
    const props = block.props as Record<string, unknown>;
    const value = block.text.toString();
    if (!markdown) {
      lines.push(...value.split('\n'));
      continue;
    }
    if (block.flavour === 'affine:code') {
      lines.push('```' + String(props.language ?? ''), value, '```');
      continue;
    }
    const type = String(props.type);
    const prefix = /^h[1-6]$/.test(type)
      ? '#'.repeat(Number(type[1])) + ' '
      : type === 'quote'
        ? '> '
        : type === 'bulleted'
          ? '- '
          : type === 'numbered'
            ? '1. '
            : type === 'todo'
              ? props.checked
                ? '- [x] '
                : '- [ ] '
              : '';
    lines.push(prefix + value);
  }
  return lines;
}
async function pdf(lines: string[]) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const file = await PDFDocument.create();
  const font = await file.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  let page = file.addPage([595, 842]),
    y = 790;
  for (const line of lines) {
    const parts = Array.from(line.replace(/\t/g, '    '));
    for (let i = 0; i < Math.max(1, parts.length); i += 55) {
      if (y < 45) {
        page = file.addPage([595, 842]);
        y = 790;
      }
      if (file.getPageCount() > 60) throw new McpError('PDF exceeds 60 pages.');
      const value = parts.slice(i, i + 55).join('');
      if (Array.from(value).every(c => supported.has(c.codePointAt(0) ?? -1))) {
        page.drawText(value, { font, x: 40, y, size: 10 });
      } else {
        // Render a line with system fonts when the built-in PDF font lacks its glyphs.
        const canvas = document.createElement('canvas');
        canvas.width = 1545;
        canvas.height = 48;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new McpError('Cannot render Unicode line.');
        ctx.font = '30px sans-serif';
        ctx.fillText(value, 0, 34, 1545);
        const img = await file.embedPng(canvas.toDataURL('image/png'));
        page.drawImage(img, { x: 40, y: y - 4, width: 515, height: 16 });
      }
      y -= 16;
    }
  }
  return { mime: 'application/pdf', data: encoded(await file.save()) };
}

async function search(access: Access, store: Store, args: Args<'search_data'>) {
  const { query, offset = 0 } = args;
  const needle = query.toLowerCase();
  const found = [];
  const map = store.spaceDoc.share.has(spreadsheetKey)
    ? spreadsheetMap(store.spaceDoc)
    : undefined;
  const calc = map && calculateSheet(map);
  const cells = map ? Array.from(map.keys()).filter(id => coordinates(id)) : [];
  const files = (
    store.getModelsByFlavour(['affine:attachment']) as AttachmentBlockModel[]
  ).filter(
    f =>
      f.props.type?.startsWith('text/') ||
      /\.(md|txt|csv|json)$/i.test(f.props.name)
  );
  const stop =
    offset + 100 < cells.length
      ? offset + 100
      : Math.min(
          cells.length + files.length,
          Math.max(offset, cells.length) + 4
        );
  for (let i = offset; i < stop; i++) {
    access.check();
    const cell = cells[i];
    if (cell) {
      const raw = map?.get(cell) ?? '';
      const value = calc?.(cell) ?? '';
      if ((raw + '\n' + value).toLowerCase().includes(needle))
        found.push({
          cell,
          raw: raw.slice(0, 256),
          value: value.slice(0, 256),
        });
    } else {
      const file = files[i - cells.length];
      const id = file.props.sourceId;
      if (!id) continue;
      const blob = await store.blobSync.get(id);
      if (!blob || blob.size > 8388608) continue;
      const text = await blob.text();
      if (store.getModelById(file.id) !== file || file.props.sourceId !== id)
        continue;
      const index = text.toLowerCase().indexOf(needle);
      if (index >= 0)
        found.push({
          blockId: file.id,
          name: file.props.name,
          index,
          snippet: text.slice(
            Math.max(index - 50, 0),
            index + needle.length + 100
          ),
        });
    }
  }
  return {
    results: found,
    nextOffset: stop < cells.length + files.length ? stop : null,
  };
}
export function exchange(
  access: Access,
  store: Store,
  call: Call<
    | 'import_xlsx'
    | 'export_xlsx'
    | 'import_document'
    | 'export_document'
    | 'search_data'
  >
) {
  if (call.name === 'import_xlsx') return importExcel(store, call.args);
  if (call.name === 'export_xlsx') return exportExcel(store, call.args.range);
  if (call.name === 'search_data') return search(access, store, call.args);
  if (call.name === 'export_document') {
    const lines = linesOf(store, call.args.format === 'markdown');
    if (lines.join('\n').length > 300000)
      throw new McpError('Document too large for export.');
    if (call.args.format === 'pdf') return pdf(lines);
    if (call.args.format === 'docx') return packWord(lines);
    return { mime: 'text/markdown', text: lines.join('\n') };
  }
  const { docId, parentId, format, data } = call.args;
  container(store, parentId);
  if (format === 'pdf') {
    if (!data.startsWith('JVBERi0')) throw new McpError('Expected a PDF.');
    return fileTool(access, store, {
      name: 'attach_file',
      args: {
        docId,
        parentId,
        data,
        mime: 'application/pdf',
        name: 'Document.pdf',
      },
    });
  }
  const lines = format === 'markdown' ? data.split(/\r?\n/) : unpackWord(data);
  const blocks = parseLines(lines, format === 'markdown');
  if (!blocks.length) throw new McpError('No readable paragraphs.');
  return editNote(store, {
    name: 'add_blocks',
    args: { docId, parentId, blocks },
  });
}
