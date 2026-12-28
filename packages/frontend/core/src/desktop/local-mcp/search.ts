import { chartSource } from '@affine/core/blocksuite/chart/table-source';
import { projections } from '@affine/core/components/spreadsheet/live-values';
import {
  calculateSheet,
  coordinates,
} from '@affine/core/components/spreadsheet/model';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  type AttachmentBlockModel,
  FrameBlockModel,
  GroupElementModel,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { type Access, type Args, McpError, withPage } from './access';
import { walk } from './blocks';
import { revisionOf } from './revision';
import {
  candidates,
  checkWorkspace,
  location,
  projectedSourceIds,
  readWithLinks,
  verifyRead,
} from './scope';

type Query = Args<'doc_search'>;
type Kind = NonNullable<Query['types']>[number];
type Field = {
  type: Kind;
  location: string;
  text: string;
  blockId?: string;
  rowId?: string;
  columnId?: string;
  property?: string;
  elementId?: string;
  cell?: string;
  raw?: string;
  value?: string;
};

function excerpt(text: string, needle: string, exact = false, collect = false) {
  const normalized = text.toLowerCase();
  if (exact && normalized.trim() !== needle) return;
  const index = normalized.indexOf(needle);
  if (index < 0) return;
  const snippet = (at: number) =>
    text.slice(Math.max(at - 80, 0), at + needle.length + 100);
  const first = { index, snippet: snippet(index) };
  if (!collect || exact) return first;
  // Show repeated claims with their surrounding text. Interpreting them
  // (including dates mentioned by the author) is left to the client.
  const occurrences = [first];
  let at = normalized.indexOf(needle, index + needle.length);
  while (at >= 0 && occurrences.length < 8) {
    occurrences.push({ index: at, snippet: snippet(at) });
    at = normalized.indexOf(needle, at + needle.length);
  }
  return { ...first, occurrences, moreOccurrences: at >= 0 };
}

// Read the calculated projection, never follow links using the parent's rights.
function sheetCells(store: Store) {
  const map = store.spaceDoc.share.has(spreadsheetKey)
    ? spreadsheetMap(store.spaceDoc)
    : undefined;
  const calculate = map && calculateSheet(map);
  const keys = new Set(map?.keys());
  if (map)
    for (const key of projections(map)?.cells.keys() ?? []) keys.add(key);
  return {
    keys: [...keys].filter(key => coordinates(key)).sort(),
    read(cell: string) {
      const raw = map?.get(cell) ?? '';
      const value = calculate?.(cell) ?? '';
      return { cell, raw, value };
    },
  };
}

function cellMatch(
  data: { cell: string; raw: string; value: string },
  needle: string,
  exact = false
) {
  const hit =
    excerpt(data.value, needle, exact) ?? excerpt(data.raw, needle, exact);
  if (hit)
    return {
      ...hit,
      cell: data.cell,
      raw: data.raw.slice(0, 256),
      value: data.value.slice(0, 256),
    };
  return;
}

// The UI's token index is asynchronous and cannot prove an exact match in
// a property, diagram label or calculated cell. Read current document fields.
function* fields(
  store: Store,
  title: string,
  wants: (kind: Kind) => boolean
): Generator<Field> {
  if (wants('title')) yield { type: 'title', location: 'title', text: title };
  if (wants('note') || wants('database')) {
    for (const block of walk(store)) {
      if (
        block.flavour === 'affine:database' ||
        block.flavour === 'affine:table'
      ) {
        if (!wants('database')) continue;
        const db = chartSource(store, block.id, true);
        if (!db) continue;
        const base = { type: 'database' as const, blockId: block.id };
        const name = (block.props as { title?: unknown }).title?.toString();
        if (name) yield { ...base, location: 'database title', text: name };
        for (const column of db.columns) {
          const field = {
            ...base,
            columnId: column.id,
            property: column.label.slice(0, 200),
          };
          yield { ...field, location: 'column', text: column.label };
          for (const rowId of db.rows) {
            yield {
              ...field,
              rowId,
              location: 'property',
              text: db.read(rowId, column.id),
            };
          }
        }
      } else if (
        wants('note') &&
        block.text &&
        block.parent?.flavour !== 'affine:database'
      ) {
        yield {
          type: 'note',
          location: block.flavour,
          blockId: block.id,
          text: block.text.toString(),
        };
      }
    }
  }
  if (wants('cell')) {
    const sheet = sheetCells(store);
    for (const key of sheet.keys) {
      const data = sheet.read(key);
      yield { type: 'cell', location: key, ...data, text: data.value };
    }
  }
  if (wants('frame')) {
    for (const model of store.getModelsByFlavour(['affine:frame'])) {
      if (model instanceof FrameBlockModel && model.displayTitle)
        yield {
          type: 'frame',
          elementId: model.id,
          blockId: model.id,
          location: 'edgeless',
          text: model.displayTitle,
        };
    }
  }
  if (wants('shape') || wants('connector') || wants('group')) {
    const elements = [...(getSurfaceBlock(store)?.elementModels ?? [])].sort(
      (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
    for (const element of elements) {
      const type = element.type;
      if (element instanceof GroupElementModel && wants('group')) {
        const text = element.displayTitle;
        if (text)
          yield {
            type: 'group',
            elementId: element.id,
            location: 'edgeless',
            text,
          };
      } else if ((type === 'shape' || type === 'connector') && wants(type)) {
        const text =
          ('liveLabel' in element
            ? (element.liveLabel as string | undefined)
            : undefined) ?? element.yMap.get('text')?.toString();
        if (text)
          yield { type, elementId: element.id, location: 'edgeless', text };
      }
    }
  }
}

const pageStride = 100_001;
export async function searchDocuments(access: Access, args: Query) {
  const ids = await candidates(access, args);
  const { limit = 10, offset = 0, match = 'text', query } = args;
  const needle = query.toLowerCase();
  const wants = (kind: Kind) => !args.types || args.types.includes(kind);
  // One opaque integer preserves the old nextOffset contract, including
  // when a page alone contains more matches than a response can hold.
  let page = Math.floor(offset / pageStride),
    skip = offset % pageStride;
  const start = page,
    started = Date.now();
  const results: Array<
    ReturnType<typeof location> &
      Omit<Field, 'text'> & {
        title: string;
        snippet: string;
        revision?: string;
        updatedAt?: number;
        template?: boolean;
      }
  > = [];
  const sourceIds = new Set<string>();
  const finish = async (nextOffset: number | null) => {
    await verifyRead(access, [...results.map(r => r.docId), ...sourceIds]);
    return {
      results,
      scanned: page - start + (skip ? 1 : 0),
      nextOffset,
      hasMore: nextOffset !== null,
    };
  };
  for (; page < ids.length; page++, skip = 0) {
    access.check();
    if (page > start && (page - start >= 200 || Date.now() - started > 12000))
      return finish(page * pageStride);
    const docId = ids[page];
    if (match === 'id' && query !== docId) continue;
    const base = location(access, docId);
    if (match === 'title' || match === 'id') {
      if (!wants('title') || !(await access.guard.can('Doc_Read', docId)))
        continue;
      const record = access.docs.list.doc$(docId).value;
      const title = record?.title$.value ?? '';
      if (match === 'title' && query !== title) continue;
      if (results.length >= limit) return finish(page * pageStride);
      results.push({
        ...base,
        title: title.slice(0, 500),
        type: 'title',
        snippet: title.slice(0, 500),
        location: match,
        template: !!record?.getProperties()?.isTemplate,
        updatedAt: record?.updatedAt$.value,
      });
      continue;
    }
    const read =
      wants('cell') ||
      wants('shape') ||
      wants('connector') ||
      wants('group') ||
      wants('frame')
        ? readWithLinks
        : withPage;
    let cursor: number | undefined;
    try {
      cursor = await read(access, docId, (store, title) => {
        const before = results.length;
        const rememberSources = () => {
          if (read === readWithLinks && results.length > before)
            for (const id of projectedSourceIds(store)) sourceIds.add(id);
        };
        const revision = revisionOf(store.spaceDoc);
        const updatedAt = access.docs.list.doc$(docId).value?.updatedAt$.value;
        let index = 0;
        for (const field of fields(store, title, wants)) {
          if (index >= pageStride - 1)
            throw new McpError(
              'Narrow the search types on this large page.',
              'SEARCH_LIMIT',
              { docId }
            );
          if (index++ < skip) continue;
          const { text, raw, value, ...ref } = field;
          const hit = field.cell
            ? cellMatch(
                { cell: field.cell, raw: raw ?? '', value: value ?? '' },
                needle,
                match === 'exact'
              )
            : excerpt(text, needle, match === 'exact', field.type === 'note');
          if (!hit) continue;
          if (results.length >= limit) {
            rememberSources();
            return index - 1;
          }
          results.push({
            ...base,
            title: title.slice(0, 500),
            ...ref,
            ...hit,
            revision,
            updatedAt,
          });
        }
        rememberSources();
        return;
      });
    } catch (error) {
      if (
        args.docId ||
        !(error instanceof McpError) ||
        error.code !== 'DOCUMENT_UNAVAILABLE'
      )
        throw error;
    }
    if (cursor !== undefined) {
      skip = cursor;
      return finish(page * pageStride + cursor);
    }
  }
  return finish(null);
}

export async function searchData(access: Access, args: Args<'search_data'>) {
  checkWorkspace(access, args.workspaceId);
  return readWithLinks(access, args.docId, async (store, title) => {
    const { query, offset = 0 } = args;
    const needle = query.toLowerCase();
    const found = [];
    const sheet = sheetCells(store);
    const cells = sheet.keys;
    const files = (
      store.getModelsByFlavour(['affine:attachment']) as AttachmentBlockModel[]
    ).filter(
      f =>
        f.props.type?.startsWith('text/') ||
        /\.(md|txt|csv|json)$/i.test(f.props.name)
    );
    files.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
        const hit = cellMatch(sheet.read(cell), needle, args.exact);
        if (hit) found.push({ ...hit, type: 'cell', location: cell });
      } else {
        const file = files[i - cells.length];
        const id = file.props.sourceId;
        if (!id) continue;
        const blob = await store.blobSync.get(id);
        if (!blob || blob.size > 8388608) continue;
        const text = await blob.text();
        if (store.getModelById(file.id) !== file || file.props.sourceId !== id)
          continue;
        const hit = excerpt(text, needle, args.exact);
        if (hit)
          found.push({
            ...hit,
            type: 'attachment',
            location: 'attachment',
            blockId: file.id,
            name: file.props.name,
          });
      }
    }
    await verifyRead(access, [args.docId]);
    return {
      results: found.map(hit => ({
        ...location(access, args.docId),
        title: title.slice(0, 500),
        ...hit,
      })),
      nextOffset: stop < cells.length + files.length ? stop : null,
    };
  });
}
