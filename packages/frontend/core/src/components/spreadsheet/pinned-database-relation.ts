import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import type { LinkSpec } from './live-values';
import { coordinates, type SheetMap } from './model';
import {
  isPinnedDatabaseSpec,
  pinnedDatabaseScalarTypes,
} from './pinned-database-projection';
import { contains, overlaps, rangeOf, region } from './sheet-layout';

export function validatePinnedRelation(source: Store, link: LinkSpec) {
  const target = region(link.range);
  if (!target || source.id !== link.sourceDocId || !isPinnedDatabaseSpec(link))
    return false;
  const width = target.b.column - target.a.column + 1;
  const height = target.b.row - target.a.row + 1;
  if (
    width * height > 50000 ||
    width !== link.columns.length ||
    height !== link.rowIds.length + (link.header === false ? 0 : 1)
  )
    return false;
  const model = source.getModelById(link.databaseId);
  if (model?.flavour !== 'affine:database') return false;
  const db = model as DatabaseBlockModel;
  return (
    link.rowIds.every(id => source.getModelById(id)?.parent?.id === db.id) &&
    link.columns.every(id =>
      db.props.columns.some(
        column => column.id === id && pinnedDatabaseScalarTypes.has(column.type)
      )
    )
  );
}

export type LinkDestination =
  | { range: string; error?: never }
  | { range?: never; error: 'invalid' | 'limit' | 'occupied' };
/** Refuse overlapping data or structural/authority markers. A damaged link
 * must not be silently overwritten by the native picker or MCP. */
export function validateLinkDestination(
  map: SheetMap,
  range: string
): LinkDestination {
  const box = region(range);
  if (!box) return { error: 'invalid' };
  let count = (box.b.row - box.a.row + 1) * (box.b.column - box.a.column + 1);
  let linkCount = 0;
  for (const [key, value] of map) {
    if (key.startsWith('link:')) {
      const linked = region(key.slice(5));
      if (!linked || overlaps(box, linked)) return { error: 'occupied' };
      count +=
        (linked.b.row - linked.a.row + 1) *
        (linked.b.column - linked.a.column + 1);
      linkCount++;
      continue;
    }
    if (key.startsWith('merge:')) {
      const merged = region(value);
      if (!merged || overlaps(box, merged)) return { error: 'occupied' };
      continue;
    }
    const point = coordinates(
      key.startsWith('authority:')
        ? key.slice(10)
        : key.startsWith('checkbox:')
          ? key.slice(9)
          : key
    );
    if (point && contains(box, point)) return { error: 'occupied' };
  }
  if (count > 50000 || linkCount >= 32) return { error: 'limit' };
  return { range: rangeOf(box) };
}
