import { chartSource } from '@affine/core/blocksuite/chart/table-source';
import { links } from '@affine/core/components/spreadsheet/live-values';
import {
  address,
  calculateSheet,
  coordinates,
  type SheetMap,
} from '@affine/core/components/spreadsheet/model';
import {
  overlaps,
  region,
} from '@affine/core/components/spreadsheet/sheet-layout';
import type { Store } from '@blocksuite/affine/store';

import { type Args, McpError } from './access';
import type { Finding } from './audit';

type Rules = NonNullable<Args<'audit_document'>['duplicates']>;
type Occurrence = {
  docId: string;
  blockId?: string;
  rowId?: string;
  columnId?: string;
  cell?: string;
};
type Column = { id: string; label: string };
type Source = {
  columns: Column[];
  rows: string[];
  read: (row: string, column: string) => string;
};
type Edge = {
  docId: string;
  range: string;
  sourceDocId: string;
  sourceRange: string;
};

function ipv4(value: string) {
  const parts = value.split('.');
  return (
    parts.length === 4 &&
    parts.every(p => /^(0|[1-9][0-9]{0,2})$/.test(p) && Number(p) < 256)
  );
}

// Only original records count. A projected copy of an inventory must not
// become evidence of a second device using the same address.
function sheetRows(map: SheetMap): Source {
  const columns: Column[] = [];
  const rows = new Set<string>();
  const calculate = calculateSheet(map);
  for (const key of map.keys()) {
    const pos = coordinates(key);
    if (!pos) continue;
    if (pos.row === 0)
      columns.push({ id: String(pos.column), label: calculate(key) });
    else rows.add(String(pos.row));
  }
  return {
    columns,
    rows: [...rows].sort((a, b) => Number(a) - Number(b)),
    read: (row, col) => {
      const cell = address(Number(row), Number(col));
      return map.has(cell) ? calculate(cell) : '';
    },
  };
}

export class AuditRules {
  private readonly first = new Map<string, Occurrence>();
  private readonly edges: Edge[] = [];
  private count = 0;
  readonly checked: number[];
  constructor(private readonly rules: Rules = []) {
    this.checked = rules.map(() => 0);
    for (const rule of rules) {
      if (rule.kind === 'ipv4' && !rule.groupBy?.length)
        throw new McpError(
          'Choose a network or routing domain in groupBy for IPv4 comparisons.',
          'INVALID_ARGUMENT',
          { field: 'duplicates.groupBy' }
        );
    }
  }

  inspect(store: Store, map: SheetMap | undefined) {
    const hits: Finding[] = [];
    if (map)
      for (const link of links(map)) {
        if (link.sourceRange)
          this.edges.push({
            docId: store.id,
            range: link.range,
            sourceDocId: link.sourceDocId,
            sourceRange: link.sourceRange,
          });
      }
    if (!this.rules.length) return hits;
    if (map)
      for (const hit of this.compare(sheetRows(map), store.id)) hits.push(hit);
    for (const block of store.getModelsByFlavour([
      'affine:database',
      'affine:table',
    ])) {
      const db = chartSource(store, block.id, true);
      if (db)
        for (const hit of this.compare(db, store.id, block.id)) hits.push(hit);
    }
    return hits;
  }

  private *compare(source: Source, docId: string, blockId?: string) {
    const columns = new Map<string, string[]>();
    for (const col of source.columns) {
      const label = col.label.trim().toLowerCase();
      columns.set(label, [...(columns.get(label) ?? []), col.id]);
    }
    for (const [index, rule] of this.rules.entries()) {
      const names = [rule.field, ...(rule.groupBy ?? [])];
      const fields = names.map(name => columns.get(name.toLowerCase()) ?? []);
      // Missing and ambiguous headings cannot establish a valid comparison.
      if (fields.some(ids => ids.length !== 1)) continue;
      const [columnId, ...groupIds] = fields.map(ids => ids[0]);
      for (const rowId of source.rows) {
        if (++this.count > 100000)
          throw new McpError(
            'Narrow duplicate checks to fewer rows or rules.',
            'AUDIT_LIMIT'
          );
        const read = (id: string) => source.read(rowId, id).trim();
        const value = read(columnId);
        if (!value || rule.ignore?.includes(value) || value.length > 256)
          continue;
        if (rule.kind === 'ipv4' && !ipv4(value)) continue;
        const group = groupIds.map(read);
        if (group.some(s => !s || s.length > 256 || s.startsWith('#')))
          continue;
        this.checked[index]++;
        const key = JSON.stringify([index, group, value]);
        const here: Occurrence = blockId
          ? { docId, blockId, rowId, columnId }
          : { docId, cell: address(Number(rowId), Number(columnId)) };
        const previous = this.first.get(key);
        if (!previous) {
          this.first.set(key, here);
          continue;
        }
        yield {
          ...here,
          code: rule.kind === 'ipv4' ? 'DUPLICATE_IP' : 'DUPLICATE_VALUE',
          severity: 'warning' as const,
          evidence: {
            field: rule.field,
            value,
            groupBy: rule.groupBy ?? [],
            group,
            previous,
          },
          message: 'Repeated ' + rule.field + ' in the same comparison group.',
          action:
            'Compare both records and check legitimate exceptions before editing.',
        };
      }
    }
  }

  cycles() {
    return rangeCycles(this.edges);
  }
}

// A pair of pages may legitimately reference unrelated areas of each other.
// Detect loops between overlapping ranges, never merely between page IDs.
export function rangeCycles(edges: Edge[]) {
  if (edges.length > 1000)
    throw new McpError(
      'Narrow the audit to fewer linked ranges.',
      'AUDIT_LIMIT'
    );
  const ranges = edges.map(e => ({
    from: region(e.range),
    to: region(e.sourceRange),
  }));
  const done = new Set<number>(),
    active = new Set<number>(),
    cyclic = new Set<number>();
  const visit = (i: number) => {
    if (active.has(i)) {
      const path = [...active];
      for (const n of path.slice(path.indexOf(i))) cyclic.add(n);
      return;
    }
    if (done.has(i)) return;
    active.add(i);
    const target = ranges[i].to;
    if (target)
      for (const [j, edge] of edges.entries()) {
        const source = ranges[j].from;
        if (
          source &&
          edges[i].sourceDocId === edge.docId &&
          overlaps(target, source)
        )
          visit(j);
      }
    active.delete(i);
    done.add(i);
  };
  edges.forEach((_, i) => visit(i));
  return [...cyclic].map(i => edges[i]);
}
