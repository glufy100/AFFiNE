import type {
  DatabaseBlockModel,
  TableBlockModel,
} from '@blocksuite/affine/model';
import type { BlockModel, Text } from '@blocksuite/affine/store';

import { label } from './labels';
import type { LinkedProps, Order } from './model';

export type Column = DatabaseBlockModel['props']['columns'][number];
export type Row = { id: string; title: string; values: string[] };

const textFlavours = new Set([
  'affine:paragraph',
  'affine:list',
  'affine:code',
]);

export function accepts(model: BlockModel, kind: LinkedProps['kind']) {
  if (kind === 'database') return model.flavour === 'affine:database';
  // Never follow another reference. Even two pages pointing at each
  // other can render only actual source blocks.
  return (
    model.flavour === 'affine:table' ||
    (textFlavours.has(model.flavour) &&
      !!model.text &&
      model.parent?.flavour !== 'affine:database')
  );
}

export function preview(model: BlockModel) {
  if (model.flavour === 'affine:database') {
    const db = model as DatabaseBlockModel;
    return (
      (db.props.title.toString() || label('empty')) + ' · ' + db.children.length
    );
  }
  if (model.flavour === 'affine:table') {
    const { rows, columns } = (model as TableBlockModel).props;
    return (
      label('sourceTable') +
      ' · ' +
      Object.keys(rows).length +
      ' × ' +
      Object.keys(columns).length
    );
  }
  return model.text?.toString().trim().slice(0, 120) || label('empty');
}

// Replace only the changed range. Replacing the complete Y.Text would
// discard formatting on untouched characters and overwrite concurrent edits.
export function patchText(text: Text, before: string, after: string) {
  if (
    before === after ||
    text.toString() !== before ||
    text.length !== before.length
  )
    return;
  let start = 0;
  let end = before.length;
  let nextEnd = after.length;
  while (start < Math.min(end, nextEnd) && before[start] === after[start])
    start++;
  if (start && /[\uD800-\uDBFF]/.test(before[start - 1])) start--;
  while (
    end > start &&
    nextEnd > start &&
    before[end - 1] === after[nextEnd - 1]
  ) {
    end--;
    nextEnd--;
  }
  if (end < before.length && /[\uDC00-\uDFFF]/.test(before[end])) {
    end++;
    nextEnd++;
  }
  text.replace(start, end - start, after.slice(start, nextEnd));
}

export function filterRows(rows: Row[], query: string, order: Order) {
  const match = query.trim().toLocaleLowerCase();
  const result = rows.filter(
    row =>
      !match ||
      [row.title, ...row.values].some(v =>
        v.toLocaleLowerCase().includes(match)
      )
  );
  if (order === 'asc' || order === 'desc') {
    const sign = order === 'asc' ? 1 : -1;
    result.sort(
      (a, b) =>
        sign * a.title.localeCompare(b.title, undefined, { numeric: true })
    );
  }
  return result;
}

export function options(column: Column) {
  const choices: { id: string; value: string }[] = [];
  if (Array.isArray(column.data.options)) {
    for (const option of column.data.options) {
      if (typeof option?.id === 'string' && typeof option.value === 'string')
        choices.push(option);
    }
  }
  return choices;
}

export function localDate(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function displayValue(column: Column, value: unknown) {
  if (column.type === 'checkbox') return label(value ? 'yes' : 'no');
  if (value == null) return '';
  if (column.type === 'date' || column.type === 'created-time')
    return localDate(value);
  if (column.type === 'select' || column.type === 'multi-select') {
    const ids = Array.isArray(value) ? value : [value];
    return options(column)
      .filter(option => ids.includes(option.id))
      .map(option => option.value)
      .join(', ');
  }
  if (typeof value === 'object' && value.toString === Object.prototype.toString)
    return '—';
  return String(value);
}
