import type { Store } from '@blocksuite/affine/store';

import { setSheetCell } from '../../components/spreadsheet/cell-checkbox';
import { bindSources } from '../../components/spreadsheet/live-sources';
import {
  canonicalCellWritable,
  canWriteLiveCell,
  captureLiveCell,
  cellAuthority,
  linkedCell,
  links,
  liveCellAuthority,
  liveCellIdentity,
  onProjection,
  setSourceExclusive,
  toggleLiveCellAuthority,
  writeLiveCell,
} from '../../components/spreadsheet/live-values';
import {
  coordinates,
  hasSpreadsheetCells,
} from '../../components/spreadsheet/model';
import { editSheet } from '../../components/spreadsheet/sheet-history';
import {
  canWrite as validValue,
  cellAt,
  contains,
  merges,
  region,
  sheetRules,
} from '../../components/spreadsheet/sheet-layout';
import {
  spreadsheetKey,
  spreadsheetMap,
} from '../../modules/doc/spreadsheet-storage';
import { dashboardSheet } from '../linked-data/dashboard-source';
import type { ScheduleSource } from '../linked-data/gantt-data';
import type { SourceServices } from '../linked-data/source';
import { readDashboardSheet } from './dashboard-sheet-data';
export { readDashboardSheet } from './dashboard-sheet-data';

/** A sheet dashboard/schedule consumes the same transient authorized
 * projection as the grid. Yjs alone cannot notify it when a remote source
 * loads, changes access or publishes new projected values. */
export function observeDashboardSheet(
  store: Store,
  { docs, guard }: SourceServices,
  refresh: () => void
) {
  if (!store.spaceDoc.share.has(spreadsheetKey)) return () => {};
  const map = spreadsheetMap(store.spaceDoc);
  let active = true;
  const update = () => {
    if (active) refresh();
  };
  const off = onProjection(map, update);
  const binding = bindSources(store, docs, guard);
  void binding.ready.then(update).catch(update);
  return () => {
    active = false;
    off();
    binding.release();
  };
}

export function scheduleSheet(
  store: Store,
  canWrite: () => boolean,
  destination: { docId: string; blockId: string },
  authorityEnabled = false
): ScheduleSource {
  const map = spreadsheetMap(store.spaceDoc);
  const { fields, scheduleRows: rows } = readDashboardSheet(store);
  const rowKeys = new Set(rows.map(row => row.key));
  const fieldKeys = new Set(fields.map(field => field.id));
  const matchingLinks = (cell: string) => {
    const p = coordinates(cell);
    return p
      ? links(map).filter(link => {
          const area = region(link.range);
          return area && contains(area, p);
        })
      : [];
  };
  const isLinked = (cell: string) =>
    linkedCell(map, cell) !== undefined || matchingLinks(cell).length > 0;
  const isPinned = (cell: string) =>
    matchingLinks(cell).some(link => !!link.databaseId);
  const alias = 'schedule:' + destination.docId + ':' + destination.blockId;
  const writer = (cell: string) =>
    JSON.stringify([destination.docId, alias, cell]);
  const structural = (cell: string) => {
    const p = coordinates(cell);
    const raw = map.get(cell) ?? '';
    return (
      !!p &&
      map.get('locked:' + cell) !== '1' &&
      !merges(map).some(
        merge => contains(merge, p) && cellAt(merge.a) !== cell
      ) &&
      !raw.trimStart().startsWith('=') &&
      !raw.startsWith("'")
    );
  };
  const validField = (row: string, field: string) =>
    rowKeys.has(row) &&
    fieldKeys.has(field) &&
    row !== '1' &&
    !!coordinates(field + row);
  const snapshots = new Map<
    string,
    {
      raw: string | undefined;
      owner: string | undefined;
      linkFingerprint: string;
      identity: string | undefined;
      capture: (() => boolean) | undefined;
      pinned: boolean;
      linked: boolean;
    }
  >();
  const capture = (cell: string) => {
    const old = snapshots.get(cell);
    if (old) return old;
    const state = {
      raw: map.get(cell),
      owner: cellAuthority(map, cell),
      linkFingerprint: JSON.stringify(matchingLinks(cell)),
      identity: liveCellIdentity(map, cell, alias),
      capture: captureLiveCell(map, cell, alias),
      pinned: isPinned(cell),
      linked: isLinked(cell),
    };
    snapshots.set(cell, state);
    return state;
  };
  const unchanged = (cell: string, state = capture(cell)) =>
    state.linkFingerprint === JSON.stringify(matchingLinks(cell)) &&
    state.pinned === isPinned(cell) &&
    state.linked === isLinked(cell) &&
    state.identity === liveCellIdentity(map, cell, alias) &&
    (state.capture ? state.capture() : !state.pinned);
  const directWritable = (cell: string) =>
    structural(cell) && canonicalCellWritable(map, cell, writer(cell));
  const writable = (row: string, field: string) => {
    const cell = field + row;
    return (
      canWrite() &&
      validField(row, field) &&
      (isLinked(cell)
        ? canWriteLiveCell(map, cell, undefined, alias)
        : directWritable(cell))
    );
  };
  const canChangeAuthority = (row: string, field: string) => {
    const cell = field + row;
    return (
      authorityEnabled &&
      canWrite() &&
      validField(row, field) &&
      (isLinked(cell)
        ? liveCellAuthority(map, cell, alias).editable
        : structural(cell))
    );
  };
  return {
    fields,
    rows,
    canWrite: writable,
    fieldIdentity(row, field) {
      const state = capture(field + row);
      return JSON.stringify([
        alias,
        row,
        field,
        state.linkFingerprint,
        state.identity,
        state.owner,
      ]);
    },
    authority(row, field) {
      if (!authorityEnabled) return;
      const cell = field + row;
      capture(cell);
      if (!validField(row, field)) return;
      if (isLinked(cell)) {
        const control = liveCellAuthority(map, cell, alias);
        return {
          selected: control.selected,
          editable: canChangeAuthority(row, field),
        };
      }
      return {
        selected: cellAuthority(map, cell) === writer(cell),
        editable: canChangeAuthority(row, field),
      };
    },
    toggleAuthority(row, field) {
      const cell = field + row;
      const state = capture(cell);
      if (!canChangeAuthority(row, field) || !unchanged(cell, state))
        return false;
      if (state.linked)
        return toggleLiveCellAuthority(
          map,
          cell,
          alias,
          undefined,
          () => canChangeAuthority(row, field) && unchanged(cell, state)
        );
      if (
        state.owner !== cellAuthority(map, cell) ||
        state.raw !== map.get(cell)
      )
        return false;
      editSheet(map, () =>
        setSourceExclusive(
          map,
          cell,
          state.owner !== writer(cell),
          writer(cell)
        )
      );
      return true;
    },
    write(row, field, before, value) {
      const cell = field + row;
      const state = capture(cell);
      if (
        !writable(row, field) ||
        !unchanged(cell, state) ||
        value.trimStart().startsWith('=')
      )
        return false;
      if (state.linked)
        return writeLiveCell(
          map,
          cell,
          value,
          before,
          undefined,
          () => writable(row, field) && unchanged(cell, state),
          alias
        );
      if (
        (map.get(cell) ?? '') !== before ||
        state.owner !== cellAuthority(map, cell) ||
        !validValue(sheetRules(map), cell, value)
      )
        return false;
      editSheet(map, () => setSheetCell(map, cell, value, writer(cell)));
      return true;
    },
  };
}

export const sheetReader = dashboardSheet({
  available: hasSpreadsheetCells,
  read: readDashboardSheet,
  observe: observeDashboardSheet,
  schedule: scheduleSheet,
});
