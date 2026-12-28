import { chartSource } from '@affine/core/blocksuite/chart/table-source';
import { links } from '@affine/core/components/spreadsheet/live-values';
import {
  coordinates,
  type SheetMap,
} from '@affine/core/components/spreadsheet/model';
import {
  isPinnedDatabaseSpec,
  maxPinnedDatabaseRows,
  pinnedDatabaseScalarTypes,
} from '@affine/core/components/spreadsheet/pinned-database-projection';
import {
  contains,
  overlaps,
  rangeOf,
  region,
  sheetRules,
  sizeKey,
  toggleMerge,
} from '@affine/core/components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { nanoid } from 'nanoid';
import { Doc } from 'yjs';

import {
  type Access,
  type Args,
  assertReadableNow,
  McpError,
  previewOnly,
  withPage,
} from './access';
import { revisionOf } from './revision';
import { sheetTool } from './sheets';

type Batch = Args<'batch_spreadsheet'>;
type Operation = Batch['operations'][number];
type Link = Extract<Operation, { kind: 'link' }>;
function area(range: string) {
  const box = region(range);
  if (!box) throw new McpError('Invalid range ' + range);
  const width = box.b.column - box.a.column + 1,
    height = box.b.row - box.a.row + 1;
  if (width * height > 50000)
    throw new McpError('Limit each range to 50000 cells.');
  return { ...box, width, height };
}
export function validateLink(
  source: Store,
  docId: string,
  op: Link,
  pendingDestinations: string[] = []
) {
  const target = area(op.range);
  if (!!op.sourceRange === !!op.databaseId)
    throw new McpError('Choose a sourceRange or a databaseId.');

  if (op.sourceRange) {
    const from = area(op.sourceRange);
    if (
      op.sourceDocId === docId ||
      from.width !== target.width ||
      from.height !== target.height ||
      op.columns ||
      op.rowIds ||
      op.header !== undefined
    )
      throw new McpError('Select a matching rectangle on another page.');
    if (
      pendingDestinations.some(range => overlaps(from, area(range))) ||
      (source.spaceDoc.share.has(spreadsheetKey) &&
        links(spreadsheetMap(source.spaceDoc)).some(l =>
          overlaps(from, area(l.range))
        ))
    )
      throw new McpError('Link directly to the original range.');
  } else if (op.databaseId) {
    if (op.rowIds !== undefined) {
      const model = source.getModelById(op.databaseId);
      if (model?.flavour !== 'affine:database')
        throw new McpError(
          'Pinned relations require a native database.',
          'INVALID_SOURCE'
        );
      const database = model as DatabaseBlockModel;
      const columns = op.columns;
      const rows = op.rowIds;
      const validTypes = pinnedDatabaseScalarTypes;
      if (
        !isPinnedDatabaseSpec(op) ||
        !columns?.length ||
        rows.length > maxPinnedDatabaseRows ||
        columns.length !== target.width ||
        rows.length + (op.header === false ? 0 : 1) !== target.height ||
        !rows.every(
          id => source.getModelById(id)?.parent?.id === database.id
        ) ||
        !columns.every(id =>
          database.props.columns.some(
            c => c.id === id && validTypes.has(c.type)
          )
        )
      )
        throw new McpError(
          'Pinned relation requires unique existing native row IDs, scalar column IDs, and the exact rectangle size.',
          'INVALID_SOURCE'
        );
      return { ...op, columns, rowIds: rows };
    }
    const db = chartSource(source, op.databaseId, true);
    if (!db) throw new McpError('Database unavailable.');
    const columns = op.columns ?? db.columns.map(c => c.id);
    if (
      columns.length !== target.width ||
      columns.some(id => !db.columns.some(c => c.id === id))
    )
      throw new McpError(
        'Match the destination width to valid database column IDs.'
      );
    return { ...op, columns };
  }
  return op;
}

export async function batchSpreadsheet(access: Access, args: Batch) {
  const sourceIds = [
    ...new Set(
      args.operations.flatMap(op =>
        op.kind === 'link' ? [op.sourceDocId] : []
      )
    ),
  ];
  const sources = new Map<string, Store>();
  const scope = {
    ...access,
    capture: undefined,
    target: undefined,
    readSources: new Set<string>(),
  };
  const apply = () =>
    withPage(
      access,
      args.docId,
      store => {
        const checked = args.operations.map(op => {
          if (op.kind !== 'link') return op;
          const source = sources.get(op.sourceDocId);
          if (!source)
            throw new McpError(
              'Linked source unavailable.',
              'DOCUMENT_UNAVAILABLE'
            );
          assertReadableNow(access, source.id);
          return validateLink(source, args.docId, op);
        });
        return applyBatch(store, { ...args, operations: checked });
      },
      true
    );
  const open = async (
    index: number
  ): Promise<ReturnType<typeof applyBatch>> => {
    if (index >= sourceIds.length) return apply();
    const id = sourceIds[index];
    return withPage(scope, id, source => {
      sources.set(id, source);
      return open(index + 1);
    });
  };
  return open(0);
}

function addLink(map: SheetMap, op: Link) {
  const box = area(op.range);
  const existing = links(map);
  const used = existing.map(link => area(link.range));
  if (
    existing.length >= 32 ||
    used.reduce((n, r) => n + r.width * r.height, box.width * box.height) >
      50000
  )
    throw new McpError('Too many linked cells or ranges.');
  if (used.some(r => overlaps(box, r)))
    throw new McpError('Unlink the existing range first.');
  for (const key of map.keys()) {
    const pos = coordinates(key.startsWith('authority:') ? key.slice(10) : key);
    if (pos && contains(box, pos))
      throw new McpError('Choose an empty destination.');
  }
  const range = rangeOf(box);
  map.set('link:' + range, JSON.stringify({ ...op, range }));
}

function addRule(
  map: SheetMap,
  rule: Extract<Operation, { kind: 'rule' }>['rule']
) {
  const box = area(rule.range);
  if (sheetRules(map).length >= 100)
    throw new McpError('Limit the sheet to 100 rules.');
  if (rule.kind === 'filter' && box.width !== 1)
    throw new McpError('Filter a single column.');
  if (rule.kind === 'format' && !rule.background && !rule.color)
    throw new McpError('Choose a format color.');
  if (rule.operator === 'oneOf' && !rule.choices?.length)
    throw new McpError('Missing choices.');
  if (
    !['number', 'notEmpty', 'oneOf'].includes(rule.operator) &&
    rule.value === undefined
  )
    throw new McpError('Missing rule value.');
  if (
    ['greater', 'less', 'between'].includes(rule.operator) &&
    (!rule.value?.trim() || !Number.isFinite(Number(rule.value)))
  )
    throw new McpError('Use a numeric threshold.');
  if (
    rule.operator === 'between' &&
    (rule.max === undefined || rule.max < Number(rule.value))
  )
    throw new McpError('Invalid interval.');
  const key = 'rule:' + nanoid();
  map.set(key, JSON.stringify({ ...rule, range: rangeOf(box) }));
  return key;
}

// Yjs transactions batch observer events, but do not roll back thrown errors.
// Run the same writes against an isolated copy before touching the document.
export function applyBatch(store: Store, args: Batch) {
  const preview = previewOnly(store, args);
  // A note without a sheet must stay that way even in the in-memory Y.Doc.
  const map =
    preview && !store.spaceDoc.share.has(spreadsheetKey)
      ? new Map<string, string>()
      : spreadsheetMap(store.spaceDoc);
  const scratch = new Doc();
  try {
    const staged = spreadsheetMap(scratch);
    scratch.transact(() => {
      for (const [k, v] of map) staged.set(k, v);
    });
    const ruleIds: string[] = [];
    let count = 0;
    for (const op of args.operations) {
      switch (op.kind) {
        case 'cells':
          count += op.cells.length;
          if (count > 5000)
            throw new McpError('Limit a batch to 5000 cell writes.');
          sheetTool({ spaceDoc: scratch } as Store, {
            name: 'write_cells',
            args: { docId: args.docId, cells: op.cells },
          });
          break;
        case 'resize': {
          const p = coordinates(op.at.toUpperCase()),
            row = op.axis === 'row';
          if (
            !p ||
            (op.pixels &&
              (op.pixels < (row ? 24 : 48) || op.pixels > (row ? 480 : 1200)))
          )
            throw new McpError(
              'Invalid size. Use 24–480 for rows, 48–1200 for columns or 0 to reset.'
            );
          const key = sizeKey(op.axis, p[op.axis]);
          if (op.pixels) staged.set(key, String(op.pixels));
          else staged.delete(key);
          break;
        }
        case 'merge':
          if (!toggleMerge(staged, area(op.range), !!op.unmerge))
            throw new McpError('Invalid or overlapping merge.');
          break;
        case 'rule':
          ruleIds.push(addRule(staged, op.rule));
          break;
        case 'removeRule':
          if (!op.ruleId.startsWith('rule:') || !staged.has(op.ruleId))
            throw new McpError('Unknown rule.');
          staged.delete(op.ruleId);
          break;
        case 'link':
          addLink(staged, op);
          break;
        case 'unlink': {
          const key = 'link:' + rangeOf(area(op.range));
          if (!staged.has(key)) throw new McpError('Unknown linked range.');
          staged.delete(key);
          break;
        }
      }
    }
    const changed = Array.from(
      new Set([...map.keys(), ...staged.keys()])
    ).filter(k => map.get(k) !== staged.get(k));
    if (!preview)
      store.spaceDoc.transact(() => {
        for (const key of changed) {
          const value = staged.get(key);
          if (value === undefined) map.delete(key);
          else map.set(key, value);
        }
      });
    return {
      revision: revisionOf(store.spaceDoc),
      changed: changed.length,
      preview,
      ruleIds: preview ? [] : ruleIds,
    };
  } finally {
    scratch.destroy();
  }
}
