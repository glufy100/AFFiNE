import {
  address,
  coordinates,
  needsTextEscape,
  sheetCalculator,
} from '@affine/reader/spreadsheet';
import { applyUpdate, Doc, Map as YMap, Text } from 'yjs';
import { z } from 'zod/v3';
import { zodToJsonSchema } from 'zod-to-json-schema';

import type { DocReader } from '../../../core/doc';
import type { WorkspaceMcpToolDefinition } from './provider';

type Source = Pick<
  DocReader,
  'getDoc' | 'getDocCanvas' | 'getDocMarkdown' | 'listWorkspaceDocIds'
>;
const docId = z.string().trim().min(1).max(256);
const offset = z.number().int().min(0).max(10000000).optional();
const range = z
  .string()
  .trim()
  .max(24)
  .regex(/^[A-Za-z]{1,3}[1-9]\d*(?::[A-Za-z]{1,3}[1-9]\d*)?$/);
const page = z.object({ docId, offset }).strict();
const sheet = z.object({ docId, range }).strict();
const listing = z.object({ offset }).strict();
const database = page.extend({ databaseId: docId });
const query = page.extend({ query: z.string().min(1).max(200) });
const markdown = z.object({ docId, format: z.literal('markdown') }).strict();
const catalog = [
  [
    'list_documents',
    'List readable, non-trashed documents in this workspace.',
    listing,
  ],
  ['list_blocks', 'List page blocks with native IDs and text.', page],
  ['list_canvas', 'List canvas elements and blocks with bounds.', page],
  ['list_charts', 'List chart definitions and their sources.', page],
  ['list_chart_sources', 'Find tables and databases in this document.', page],
  [
    'list_attachments',
    'List attachment metadata without fetching file contents.',
    page,
  ],
  ['read_database', 'Read a page of database rows by block ID.', database],
  [
    'read_spreadsheet',
    'Read up to 200 spreadsheet cells with formulas and calculated values.',
    sheet,
  ],
  [
    'export_csv',
    'Get a safely quoted CSV of calculated values for up to 200 cells.',
    sheet,
  ],
  [
    'search_data',
    'Search saved cell text and formulas, 200 cells at a time.',
    query,
  ],
  ['export_document', 'Export readable page content as Markdown.', markdown],
] as const;

function batch<T>(items: T[], start = 0, size = 25) {
  const results = items.slice(start, start + size);
  return {
    results,
    nextOffset:
      start + results.length < items.length ? start + results.length : null,
  };
}
function clipped(v: unknown) {
  return String(v ?? '').slice(0, 12000);
}
function result(value: unknown, isError = false) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text.length > 1000000) throw new Error('Too large');
  return { content: [{ type: 'text' as const, text }], isError };
}
function fromSheet(doc: Doc, input: string, csv: boolean) {
  const map = doc.getMap<string>('affine:spreadsheet');
  const [a, b = a] = input.toUpperCase().split(':');
  const first = coordinates(a),
    last = coordinates(b);
  if (
    !first ||
    !last ||
    last.column < first.column ||
    last.row < first.row ||
    (1 + last.column - first.column) * (1 + last.row - first.row) > 200
  )
    return result('Choose an ordered range of at most 200 cells.', true);
  if (!map.size) return result('No spreadsheet.', true);
  // Apply the shared formula parser to a private snapshot. Place an additional
  // ceiling on the work across all formulas in this single remote request.
  let remaining = 250000;
  const calculate = sheetCalculator(
    key => {
      if (--remaining < 0) throw new Error('Formula budget exceeded');
      return map.get(key);
    },
    () => map.keys()
  );
  const cells = [],
    lines = [];
  for (let r = first.row; r <= last.row; r++) {
    const fields = [];
    for (let c = first.column; c <= last.column; c++) {
      const cell = address(r, c),
        raw = map.get(cell) ?? '',
        value = calculate(cell);
      if (remaining < 0) throw new Error('Calculation limit');
      if (csv)
        fields.push(
          '"' +
            (needsTextEscape(value) ? "'" : '') +
            value.replaceAll('"', '""') +
            '"'
        );
      else
        cells.push({
          cell,
          raw: raw.slice(0, 1000),
          value: value.slice(0, 1000),
          truncated: raw.length > 1000 || value.length > 1000,
          checked: map.has('checkbox:' + cell)
            ? /^(true|1|vrai)$/i.test(raw)
            : undefined,
        });
    }
    if (csv) lines.push(fields.join(';'));
  }
  return result(csv ? { csv: lines.join('\r\n') } : { cells });
}

function readData(
  name: string,
  doc: Doc,
  start: number,
  args: Record<string, unknown>
) {
  if (typeof args.range === 'string')
    return fromSheet(doc, args.range, name === 'export_csv');
  const map = doc.getMap<string>('affine:spreadsheet');
  if (name === 'search_data') {
    const part = batch(
      [...map.keys()].filter(k => coordinates(k)),
      start,
      200
    );
    const needle = String(args.query).toLowerCase();
    return result({
      ...part,
      results: part.results
        .filter(k => map.get(k)?.toLowerCase().includes(needle))
        .map(cell => ({ cell, raw: clipped(map.get(cell)) })),
    });
  }
  const blocks = doc.getMap<YMap<unknown>>('blocks');
  const items = [...blocks]
    .filter(([, v]) => v instanceof YMap)
    .map(([blockId, v]) => ({ blockId, flavour: v.get('sys:flavour'), v }));
  if (name === 'read_database') {
    const db = items.find(
      b => b.blockId === args.databaseId && b.flavour === 'affine:database'
    )?.v;
    if (!db) return result('Database unavailable.', true);
    const children = db.get('sys:children') as { toArray(): string[] };
    const data = db.toJSON();
    const part = batch(children.toArray(), start);
    const columns = (data['prop:columns'] ?? []) as {
      id: string;
      name: string;
      type: string;
    }[];
    return result({
      title: data['prop:title'],
      columns: columns.map(({ id, name, type }) => ({ id, name, type })),
      nextOffset: part.nextOffset,
      rows: part.results.map(rowId => ({
        rowId,
        title: clipped(blocks.get(rowId)?.get('prop:text')),
        values: columns.map(
          c => data['prop:cells']?.[rowId]?.[c.id]?.value ?? null
        ),
      })),
    });
  }
  if (name === 'list_charts') {
    const chartBlocks = items
      .filter(b => b.flavour === 'affine:chart')
      .map(({ blockId, v }) => ({
        chartId: blockId,
        mode: v.get('prop:sourceMode'),
        own: v.get('prop:ownChart'),
        sheet: v.get('prop:sheetChart'),
        linked: v.get('prop:linkedChart'),
        table: v.get('prop:tableChart'),
      }));
    const charts = [...map]
      .filter(([key]) => key.startsWith('chart:'))
      .map(([chartId, data]) => ({ chartId, placement: 'spreadsheet', data }));
    return result(batch<unknown>([...chartBlocks, ...charts], start, 10));
  }
  if (name === 'list_attachments') {
    return result(
      batch(
        items
          .filter(b =>
            ['affine:image', 'affine:attachment'].includes(String(b.flavour))
          )
          .map(({ blockId, v }) => ({
            blockId,
            name: v.get('prop:name') ?? v.get('prop:caption'),
            size: v.get('prop:size'),
            mime: v.get('prop:type'),
          })),
        start
      )
    );
  }
  if (name === 'list_chart_sources') {
    return result(
      batch(
        items
          .filter(b =>
            ['affine:table', 'affine:database'].includes(String(b.flavour))
          )
          .map(({ blockId, flavour, v }) => ({
            blockId,
            flavour,
            columns: v.get('prop:columns'),
            title: clipped(v.get('prop:title')),
          })),
        start
      )
    );
  }
  return result(
    batch(
      items.map(({ blockId, flavour, v }) => {
        const text = v.get('prop:text');
        return {
          blockId,
          flavour,
          type: v.get('prop:type'),
          checked: v.get('prop:checked'),
          text:
            text instanceof Text || typeof text === 'string'
              ? clipped(text)
              : undefined,
        };
      }),
      start
    )
  );
}

// Tools inherit the authenticated workspace. Never accept a workspace or
// storage GUID supplied by a caller and never follow a linked page implicitly.
export function workspaceDataTools(
  reader: Source,
  workspaceId: string,
  canRead: (id: string) => Promise<boolean>
): WorkspaceMcpToolDefinition[] {
  return catalog.map(([name, description, parser]) => ({
    name,
    title: name.split('_').join(' '),
    description,
    inputSchema: zodToJsonSchema(parser, { $refStrategy: 'none' }) as Record<
      string,
      unknown
    >,
    async execute(input, { signal }) {
      const parsed = parser.safeParse(input);
      if (!parsed.success) return result('Invalid arguments.', true);
      const args = parsed.data;
      const start = 'offset' in args ? (args.offset ?? 0) : 0;
      try {
        signal.throwIfAborted();
        const ids = await reader.listWorkspaceDocIds(workspaceId);
        const verifyResult = async (id: string) => {
          signal.throwIfAborted();
          const visible = await reader.listWorkspaceDocIds(workspaceId);
          const permitted = visible.includes(id) && (await canRead(id));
          signal.throwIfAborted();
          return permitted;
        };
        if (!('docId' in args)) {
          const docs = batch(ids, start, 20),
            results = [];
          for (const id of docs.results) {
            signal.throwIfAborted();
            if (!(await canRead(id))) continue;
            const doc = await reader.getDocMarkdown(workspaceId, id, false);
            if (doc)
              results.push({ docId: id, title: doc.title.slice(0, 500) });
          }
          // A later document load may outlive access to an earlier title.
          const [current, permissions] = await Promise.all([
            reader.listWorkspaceDocIds(workspaceId),
            Promise.all(results.map(doc => canRead(doc.docId))),
          ]);
          const visible = new Set(current);
          signal.throwIfAborted();
          return result({
            ...docs,
            results: results.filter(
              (doc, i) => visible.has(doc.docId) && permissions[i]
            ),
          });
        }
        const { docId } = args;
        if (!ids.includes(docId) || !(await canRead(docId)))
          return result('Document unavailable.', true);
        signal.throwIfAborted();
        if (name === 'list_canvas') {
          const canvas = await reader.getDocCanvas(workspaceId, docId);
          if (!(await verifyResult(docId)))
            return result('Document unavailable.', true);
          if (!canvas) return result('No canvas.', true);
          return result(batch([...canvas.blocks, ...canvas.elements], start));
        }
        if (name === 'export_document') {
          const doc = await reader.getDocMarkdown(workspaceId, docId, false);
          if (!(await verifyResult(docId)))
            return result('Document unavailable.', true);
          return doc
            ? result({ mime: 'text/markdown', text: doc.markdown })
            : result('Document unavailable.', true);
        }
        const storage = await reader.getDoc(workspaceId, docId);
        signal.throwIfAborted();
        if (!storage || storage.bin.length > 16 * 1024 * 1024)
          return result('Missing or oversized snapshot.', true);
        const doc = new Doc({ guid: docId });
        try {
          applyUpdate(doc, storage.bin);
          const value = readData(name, doc, start, args);
          if (!(await verifyResult(docId)))
            return result('Document unavailable.', true);
          return value;
        } finally {
          doc.destroy();
        }
      } catch {
        return result(
          signal.aborted ? 'Request aborted.' : 'Cannot read this document.',
          true
        );
      }
    },
  }));
}
