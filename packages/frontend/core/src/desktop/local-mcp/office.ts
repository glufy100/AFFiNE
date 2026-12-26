import { setSheetCell } from '@affine/core/components/spreadsheet/cell-checkbox';
import {
  address,
  calculateSheet,
  sheetColumns,
  sheetRows,
} from '@affine/core/components/spreadsheet/model';
import { writePolicy } from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { Store } from '@blocksuite/affine/store';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

import { type Args, McpError } from './access';
import { pos, rectangle } from './sheet-operations';

export function encoded(bytes: Uint8Array) {
  if (bytes.length > 2097152)
    throw new McpError('Export exceeds 2 MiB. Choose a smaller range.');
  let raw = '';
  for (let i = 0; i < bytes.length; i += 16000)
    raw += String.fromCharCode(...bytes.subarray(i, i + 16000));
  return btoa(raw);
}
const xml = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const base = 'http://schemas.openxmlformats.org/';
const rel = base + 'officeDocument/2006/relationships';
const sheetNS = base + 'spreadsheetml/2006/main';
const wordNS = base + 'wordprocessingml/2006/main';
const office = 'application/vnd.openxmlformats-officedocument.';
const types = base + 'package/2006/content-types';
const relations = base + 'package/2006/relationships';
function relationship(kind: string, target: string) {
  return `<Relationships xmlns="${relations}"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`;
}
function pack(main: string, kind: string, content: string, sheet?: string) {
  const extra = sheet
    ? `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${office}spreadsheetml.worksheet+xml"/>`
    : '';
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<Types xmlns="${types}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/${main}" ContentType="${office}${kind}.main+xml"/>${extra}</Types>`
    ),
    '_rels/.rels': strToU8(relationship('officeDocument', main)),
    [main]: strToU8(content),
  };
  if (sheet) {
    files['xl/_rels/workbook.xml.rels'] = strToU8(
      relationship('worksheet', 'worksheets/sheet1.xml')
    );
    files['xl/worksheets/sheet1.xml'] = strToU8(sheet);
  }
  return { mime: office + kind, data: encoded(zipSync(files)) };
}

// Read only bounded OOXML parts in memory. Never unpack files on disk or
// follow document links, macros or external workbook references.
function unpack(data: string, word = false) {
  let remaining = 8 * 1024 * 1024,
    parts = 0;
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
  if (bytes.length > 2097152) throw new McpError('Input exceeds 2 MiB.');
  const files = unzipSync(bytes, {
    filter: part => {
      if (++parts > 1500) throw new McpError('Too many ZIP members.');
      if (
        word
          ? part.name !== 'word/document.xml'
          : !/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[\w-]+\.xml)$/.test(
              part.name
            )
      )
        return false;
      remaining -= part.originalSize;
      if (remaining < 0 || !part.originalSize)
        throw new McpError('Unsupported Office file size.');
      return true;
    },
  });
  return (path: string, optional = false) => {
    if (!files[path]) {
      if (optional) return;
      throw new McpError('Missing Office document part.');
    }
    const raw = strFromU8(files[path]);
    if (/<!DOCTYPE|<!ENTITY/i.test(raw))
      throw new McpError('Unsupported XML declarations.');
    const document = new DOMParser().parseFromString(raw, 'application/xml');
    if (document.querySelector('parsererror'))
      throw new McpError('Malformed document.');
    return document;
  };
}
function all(node: Document | Element | undefined, name: string) {
  return node ? Array.from(node.getElementsByTagNameNS('*', name)) : [];
}
function contents(el: Element) {
  return all(el, 't')
    .map(t => t.textContent ?? '')
    .join('');
}
export function unpackWord(data: string) {
  const read = unpack(data, true);
  return all(read('word/document.xml'), 'p').map(contents);
}
export function packWord(lines: string[]) {
  const body = lines
    .map(s => `<w:p><w:r><w:t xml:space="preserve">${xml(s)}</w:t></w:r></w:p>`)
    .join('');
  return pack(
    'word/document.xml',
    'wordprocessingml.document',
    `<w:document xmlns:w="${wordNS}"><w:body>${body}</w:body></w:document>`
  );
}

export function importExcel(store: Store, args: Args<'import_xlsx'>) {
  const read = unpack(args.data);
  const sheet = all(read('xl/workbook.xml'), 'sheet').find(
    el => !args.sheet || el.getAttribute('name') === args.sheet
  );
  const id = sheet?.getAttributeNS(rel, 'id');
  const file = all(read('xl/_rels/workbook.xml.rels'), 'Relationship')
    .find(el => el.getAttribute('Id') === id)
    ?.getAttribute('Target');
  if (!sheet || !id || !file) throw new McpError('Worksheet not found.');
  const path = file.replace(/^\/?xl\//, '');
  if (!/^worksheets\/[\w-]+\.xml$/.test(path))
    throw new McpError('Unsupported worksheet.');
  const strings = all(read('xl/sharedStrings.xml', true), 'si').map(contents);
  const start = pos(args.origin ?? 'A1');
  const writes = new Map<string, string>();
  for (const cell of all(read('xl/' + path), 'c')) {
    const p = pos(cell.getAttribute('r') ?? '');
    const row = p.row + start.row,
      column = p.column + start.column;
    if (row >= sheetRows || column >= sheetColumns || writes.size >= 10000)
      throw new McpError('Sheet exceeds the import limit.');
    const raw = all(cell, 'v')[0]?.textContent;
    const type = cell.getAttribute('t');
    if (raw == null && all(cell, 'f').length)
      throw new McpError('Save a recalculated workbook first.');
    const value =
      type === 'inlineStr'
        ? contents(cell)
        : type === 's'
          ? strings[Number(raw)]
          : type === 'b'
            ? raw === '1'
              ? 'TRUE'
              : 'FALSE'
            : (raw ?? '');
    if (value === undefined || value.length > 8000 || value.startsWith('='))
      throw new McpError(
        'Invalid cell or formula-like text. Import values only.'
      );
    writes.set(address(row, column), value);
  }
  const map = spreadsheetMap(store.spaceDoc);
  const valid = writePolicy(map);
  for (const [key, value] of writes)
    if (!valid(key, value)) throw new McpError('Linked or invalid cell ' + key);
  store.spaceDoc.transact(() => {
    for (const [key, value] of writes) setSheetCell(map, key, value);
  });
  return { sheet: sheet.getAttribute('name'), imported: writes.size };
}
export function exportExcel(store: Store, range: string) {
  const { start, rows, columns } = rectangle(range);
  if (!store.spaceDoc.share.has(spreadsheetKey))
    throw new McpError('No spreadsheet.');
  const calc = calculateSheet(spreadsheetMap(store.spaceDoc));
  let data = '';
  for (let r = 0; r < rows; r++) {
    data += '<row r="' + (r + 1) + '">';
    for (let c = 0; c < columns; c++) {
      const v = calc(address(start.row + r, start.column + c));
      const ref = address(r, c);
      data +=
        /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && v.length < 16
          ? `<c r="${ref}"><v>${v}</v></c>`
          : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    }
    data += '</row>';
    if (data.length > 8000000) throw new McpError('Reduce the range.');
  }
  return pack(
    'xl/workbook.xml',
    'spreadsheetml.sheet',
    `<workbook xmlns="${sheetNS}" xmlns:r="${rel}"><sheets><sheet name="AFFiNE" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    `<worksheet xmlns="${sheetNS}"><sheetData>${data}</sheetData></worksheet>`
  );
}
