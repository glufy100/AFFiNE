import {
  type Access,
  observeSource,
  type SourceServices,
} from '@affine/core/blocksuite/linked-data/source';
import { I18n } from '@affine/i18n';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import type { Subscription } from 'rxjs';

import { sheetButton } from './controls';
import type { LinkSpec } from './live-values';
import { address, coordinates, type SheetMap } from './model';
import {
  maxPinnedDatabaseRows,
  pinnedDatabaseProjection,
  pinnedDatabaseScalarTypes,
} from './pinned-database-projection';
import {
  validateLinkDestination,
  validatePinnedRelation,
} from './pinned-database-relation';
import { editSheet } from './sheet-history';
import { region } from './sheet-layout';

export type PinnedRelationContext = SourceServices & {
  destination: Store;
  current: () => boolean;
};

const pageSize = 40;
const rowListLimit = 500;
function option(value: string, title: string) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = title;
  return item;
}
function field(label: string, control: HTMLElement) {
  const wrapper = document.createElement('label');
  const name = document.createElement('span');
  name.textContent = label;
  wrapper.append(name, control);
  return wrapper;
}
const unavailable = () => I18n['com.affine.spreadsheet.unavailable']();
const invalid = () => I18n['com.affine.spreadsheet.pinnedRelationInvalid']();

/** One disposable dialog owns only its selected live authorized source. */
export function mountPinnedDatabasePicker(
  map: SheetMap,
  context: PinnedRelationContext
) {
  let closeDialog: (() => void) | undefined;
  function open(initialRange: string) {
    closeDialog?.();
    const { docs, guard, destination } = context;
    const dialog = document.createElement('dialog');
    dialog.className = 'spreadsheet-pinned-relation-dialog';
    dialog.setAttribute(
      'aria-label',
      I18n['com.affine.spreadsheet.pinnedRelation']()
    );
    const title = document.createElement('h2');
    title.textContent = I18n['com.affine.spreadsheet.pinnedRelation']();
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = I18n['com.affine.linked-data.find']();
    search.setAttribute('aria-label', I18n['com.affine.linked-data.find']());
    const page = document.createElement('select');
    const dbSelect = document.createElement('select');
    const more = sheetButton(I18n['com.affine.linked-data.more']());
    const rowsSearch = document.createElement('input');
    rowsSearch.type = 'search';
    rowsSearch.placeholder =
      I18n['com.affine.spreadsheet.pinnedRelationSearchRows']();
    rowsSearch.setAttribute('aria-label', rowsSearch.placeholder);
    const rows = document.createElement('fieldset');
    const columns = document.createElement('fieldset');
    rows.className = columns.className = 'spreadsheet-pinned-choices';
    const selectionPanel = document.createElement('div');
    selectionPanel.className = 'spreadsheet-pinned-selection';
    selectionPanel.append(rows, columns);
    const headers = document.createElement('input');
    headers.type = 'checkbox';
    headers.checked = true;
    const target = document.createElement('input');
    target.value = initialRange;
    target.maxLength = 24;
    target.autocomplete = 'off';
    target.spellcheck = false;
    const summary = document.createElement('p');
    summary.setAttribute('role', 'status');
    const preview = document.createElement('div');
    preview.className = 'spreadsheet-pinned-preview';
    const buttons = document.createElement('div');
    buttons.className = 'spreadsheet-pinned-buttons';
    const cancel = sheetButton(I18n['Cancel'](), () => dialog.close());
    const inspect = sheetButton(
      I18n['com.affine.spreadsheet.pinnedRelationPreview']()
    );
    const create = sheetButton(
      I18n['com.affine.spreadsheet.pinnedRelationCreate']()
    );
    create.disabled = true;
    buttons.append(cancel, inspect, create);
    dialog.append(
      title,
      field(I18n['com.affine.linked-data.choosePage'](), search),
      page,
      more,
      field(I18n['com.affine.spreadsheet.pinnedRelationDatabase'](), dbSelect),
      rowsSearch,
      selectionPanel,
      field(I18n['com.affine.spreadsheet.pinnedRelationHeaders'](), headers),
      field(I18n['com.affine.spreadsheet.pinnedRelationTarget'](), target),
      summary,
      status,
      preview,
      buttons
    );
    page.setAttribute(
      'aria-label',
      I18n['com.affine.linked-data.choosePage']()
    );
    dbSelect.setAttribute(
      'aria-label',
      I18n['com.affine.spreadsheet.pinnedRelationDatabase']()
    );
    let active = true;
    let pageLimit = pageSize;
    let pageToken = 0;
    let generation = 0;
    let selectedPage = '';
    let selectedDb = '';
    let access: Access = { status: 'loading' };
    let sourceSub: Subscription | undefined;
    let sourceUnwatch: (() => void) | undefined;
    let pageSubscriptions: Subscription[] = [];
    let searchTimer: ReturnType<typeof setTimeout> | undefined;
    let rowIds: string[] = [];
    let columnIds: string[] = [];
    let prepared:
      | {
          generation: number;
          spec: LinkSpec;
          source: Store;
          db: DatabaseBlockModel;
        }
      | undefined;
    const current = () =>
      active &&
      dialog.isConnected &&
      context.current() &&
      map.doc === destination.spaceDoc;
    function invalidate() {
      generation++;
      prepared = undefined;
      create.disabled = true;
      preview.replaceChildren();
      status.textContent = '';
    }
    function clearSource() {
      sourceSub?.unsubscribe();
      sourceSub = undefined;
      sourceUnwatch?.();
      sourceUnwatch = undefined;
      access = { status: 'loading' };
    }
    function close() {
      if (!active) return;
      active = false;
      clearSource();
      pageSubscriptions.forEach(sub => sub.unsubscribe());
      pageSubscriptions = [];
      if (searchTimer) clearTimeout(searchTimer);
      map.unobserve(invalidate);
      dialog.remove();
      if (closeDialog === close) closeDialog = undefined;
    }
    closeDialog = close;
    dialog.addEventListener('close', close, { once: true });
    function sourceDb() {
      if (access.status !== 'ready' || access.store.id !== selectedPage) return;
      const model = access.store.getModelById(selectedDb);
      return model?.flavour === 'affine:database'
        ? (model as DatabaseBlockModel)
        : undefined;
    }
    function selectedSpec(): LinkSpec | undefined {
      const db = sourceDb();
      if (!db || !rowIds.length || !columnIds.length) return;
      let range = target.value.trim().toUpperCase();
      if (!range.includes(':')) {
        const start = coordinates(range);
        if (!start) return;
        range +=
          ':' +
          address(
            start.row + rowIds.length - (headers.checked ? 0 : 1),
            start.column + columnIds.length - 1
          );
      }
      const spec: LinkSpec = {
        sourceDocId: selectedPage,
        databaseId: db.id,
        rowIds: [...rowIds],
        columns: [...columnIds],
        header: headers.checked,
        range,
      };
      if (!validatePinnedRelation(db.store, spec)) return;
      return spec;
    }
    function updateSummary() {
      const spec = selectedSpec();
      summary.textContent = `${rowIds.length} × ${columnIds.length}${headers.checked ? ' + 1' : ''}${spec ? ' · ' + spec.range : ''}`;
    }
    function selectionChanged() {
      invalidate();
      updateSummary();
    }
    function renderChoices() {
      const db = sourceDb();
      rows.replaceChildren();
      columns.replaceChildren();
      const rowLegend = document.createElement('legend');
      rowLegend.textContent =
        I18n['com.affine.spreadsheet.pinnedRelationRows']();
      rows.append(rowLegend);
      const colLegend = document.createElement('legend');
      colLegend.textContent =
        I18n['com.affine.spreadsheet.pinnedRelationColumns']();
      columns.append(colLegend);
      if (!db) {
        updateSummary();
        return;
      }
      function check(
        list: HTMLElement,
        id: string,
        name: string,
        selected: string[],
        change: (next: string[]) => void,
        limit: number
      ) {
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.dataset.relationId = id;
        input.checked = selected.includes(id);
        input.disabled = !input.checked && selected.length >= limit;
        const ordered = input.checked
          ? `${selected.indexOf(id) + 1}. ${name}`
          : name;
        input.onchange = () => {
          change(
            input.checked
              ? [...selected, id]
              : selected.filter(item => item !== id)
          );
          renderChoices();
          selectionChanged();
          [...list.querySelectorAll('input')]
            .find(item => item.dataset.relationId === id)
            ?.focus({ preventScroll: true });
        };
        // Keep accessible label stable: the order number is a visual hint.
        input.setAttribute('aria-label', name);
        list.append(field(ordered, input));
      }
      const query = rowsSearch.value.trim().toLocaleLowerCase();
      const records = db.children.map((row, index) => ({
        id: row.id,
        name: row.text?.toString() || `${index + 1}`,
        index,
      }));
      const names = new Map<string, number>();
      records.forEach(row =>
        names.set(row.name, (names.get(row.name) ?? 0) + 1)
      );
      const byId = new Map(records.map(row => [row.id, row]));
      const selectedSet = new Set(rowIds);
      const selectedRows = rowIds.flatMap(id => {
        const row = byId.get(id);
        return row ? [row] : [];
      });
      const remaining = records.filter(
        row =>
          !selectedSet.has(row.id) &&
          (!query ||
            row.name.toLocaleLowerCase().includes(query) ||
            row.id.toLocaleLowerCase().includes(query))
      );
      [...selectedRows, ...remaining].slice(0, rowListLimit).forEach(row =>
        check(
          rows,
          row.id,
          (names.get(row.name) ?? 0) > 1
            ? `${row.name} · #${row.index + 1}`
            : row.name,
          rowIds,
          next => {
            rowIds = next;
          },
          maxPinnedDatabaseRows
        )
      );
      db.props.columns
        .filter(column => pinnedDatabaseScalarTypes.has(column.type))
        .forEach(column =>
          check(
            columns,
            column.id,
            column.name,
            columnIds,
            next => {
              columnIds = next;
            },
            256
          )
        );
      updateSummary();
    }
    function renderDatabases() {
      dbSelect.replaceChildren(
        option('', I18n['com.affine.spreadsheet.pinnedRelationDatabase']())
      );
      if (access.status === 'ready') {
        for (const model of access.store.getModelsByFlavour(
          'affine:database'
        )) {
          const db = model as DatabaseBlockModel;
          dbSelect.append(option(db.id, db.props.title.toString() || db.id));
        }
        dbSelect.value = selectedDb;
      }
      renderChoices();
    }
    function choosePage(id: string) {
      clearSource();
      selectedPage = id;
      selectedDb = '';
      rowIds = [];
      columnIds = [];
      invalidate();
      renderDatabases();
      if (!id) return;
      sourceSub = observeSource(context, id).subscribe({
        next(next) {
          if (!current() || selectedPage !== id) return;
          sourceUnwatch?.();
          sourceUnwatch = undefined;
          access = next;
          if (next.status === 'ready') {
            const refresh = () => {
              if (current()) {
                invalidate();
                renderDatabases();
              }
            };
            next.store.spaceDoc.on('afterTransaction', refresh);
            sourceUnwatch = () =>
              next.store.spaceDoc.off('afterTransaction', refresh);
          } else {
            selectedDb = '';
            rowIds = [];
            columnIds = [];
          }
          invalidate();
          renderDatabases();
          if (next.status === 'unavailable') status.textContent = unavailable();
        },
        error() {
          if (current()) {
            access = { status: 'unavailable' };
            invalidate();
            renderDatabases();
            status.textContent = unavailable();
          }
        },
      });
    }
    async function loadPages() {
      const token = ++pageToken;
      pageSubscriptions.forEach(sub => sub.unsubscribe());
      pageSubscriptions = [];
      const q = search.value.trim().toLocaleLowerCase();
      const ids = docs.list.nonTrashDocsIds$.value;
      const candidates = [
        ...new Set([selectedPage, destination.id, ...ids]),
      ].filter(id => !!id && ids.includes(id));
      // Do not inspect or expose page titles until a fresh read check succeeds.
      page.replaceChildren(
        option('', I18n['com.affine.linked-data.choosePage']())
      );
      const authorized = await Promise.all(
        candidates.slice(0, pageLimit).map(async id => {
          try {
            return (await guard.can('Doc_Read', id)) ? id : undefined;
          } catch {
            return undefined;
          }
        })
      );
      if (!current() || token !== pageToken) return;
      page.replaceChildren(
        option('', I18n['com.affine.linked-data.choosePage']())
      );
      for (const id of authorized) {
        if (
          !id ||
          !docs.list.nonTrashDocsIds$.value.includes(id) ||
          guard.can$('Doc_Read', id).value !== true
        )
          continue;
        const record = docs.list.doc$(id).value;
        if (!record) continue;
        const title = record.title$.value || id;
        if (q && id !== selectedPage && !title.toLocaleLowerCase().includes(q))
          continue;
        const item = option(id, title);
        page.append(item);
        pageSubscriptions.push(
          guard.can$('Doc_Read', id).subscribe(allowed => {
            if (allowed !== true) {
              item.remove();
              if (selectedPage === id) choosePage('');
            }
          })
        );
        pageSubscriptions.push(
          record.trash$.subscribe(trash => {
            if (trash) {
              item.remove();
              if (selectedPage === id) choosePage('');
            }
          })
        );
      }
      page.value = selectedPage;
      more.hidden = candidates.length <= pageLimit;
    }
    search.oninput = () => {
      pageLimit = search.value.trim() ? pageSize * 5 : pageSize;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        void loadPages().catch(() => {});
      }, 150);
    };
    more.onclick = () => {
      pageLimit += pageSize;
      void loadPages().catch(() => {});
    };
    page.onchange = () => choosePage(page.value);
    dbSelect.onchange = () => {
      selectedDb = dbSelect.value;
      rowIds = [];
      columnIds = [];
      selectionChanged();
      renderChoices();
    };
    rowsSearch.oninput = renderChoices;
    headers.onchange = selectionChanged;
    target.oninput = selectionChanged;
    function errorFor(error: 'invalid' | 'limit' | 'occupied') {
      return I18n[
        error === 'occupied'
          ? 'com.affine.spreadsheet.pinnedRelationOccupied'
          : error === 'limit'
            ? 'com.affine.spreadsheet.pinnedRelationLimit'
            : 'com.affine.spreadsheet.pinnedRelationInvalid'
      ]();
    }
    inspect.onclick = async () => {
      invalidate();
      const token = generation;
      const spec = selectedSpec(),
        db = sourceDb();
      if (!current() || !spec || !db) {
        status.textContent = invalid();
        return;
      }
      try {
        if (
          !(await guard.can('Doc_Read', db.store.id)) ||
          guard.can$('Doc_Read', db.store.id).value !== true ||
          !docs.list.nonTrashDocsIds$.value.includes(db.store.id)
        ) {
          if (current() && token === generation) {
            clearSource();
            selectedDb = '';
            rowIds = [];
            columnIds = [];
            invalidate();
            renderDatabases();
            status.textContent = unavailable();
          }
          return;
        }
      } catch {
        if (current() && token === generation)
          status.textContent = unavailable();
        return;
      }
      if (!current() || token !== generation || sourceDb() !== db) return;
      if (!validatePinnedRelation(db.store, spec)) {
        status.textContent = invalid();
        return;
      }
      const checked = validateLinkDestination(map, spec.range);
      if (checked.error) {
        status.textContent = errorFor(checked.error);
        return;
      }
      spec.range = checked.range;
      const rect = region(spec.range);
      if (!rect) return;
      const width = rect.b.column - rect.a.column + 1,
        height = rect.b.row - rect.a.row + 1;
      const projection = pinnedDatabaseProjection(
        db.store,
        spec,
        width,
        height
      );
      if (projection.broken) {
        status.textContent = invalid();
        return;
      }
      const table = document.createElement('table');
      const body = document.createElement('tbody');
      table.append(body);
      for (let r = 0; r < Math.min(8, height); r++) {
        const tr = document.createElement('tr');
        for (let c = 0; c < Math.min(6, width); c++) {
          const cell = document.createElement(
            r === 0 && headers.checked ? 'th' : 'td'
          );
          cell.textContent = projection.read(r, c).value;
          tr.append(cell);
        }
        body.append(tr);
      }
      const note = document.createElement('p');
      note.textContent = `${spec.range} · ${width} × ${height}`;
      preview.append(note, table);
      prepared = { generation, spec, source: db.store, db };
      create.disabled = false;
    };
    create.onclick = async () => {
      const plan = prepared;
      if (!plan || !current()) return;
      create.disabled = true;
      const stillCurrent = () =>
        current() &&
        prepared === plan &&
        generation === plan.generation &&
        sourceDb() === plan.db &&
        access.status === 'ready' &&
        access.store === plan.source;
      try {
        if (
          !(await guard.can('Doc_Read', plan.source.id)) ||
          !(await guard.can('Doc_Read', destination.id)) ||
          !(await guard.can('Doc_Update', destination.id)) ||
          !stillCurrent() ||
          !docs.list.nonTrashDocsIds$.value.includes(plan.source.id) ||
          !docs.list.nonTrashDocsIds$.value.includes(destination.id) ||
          guard.can$('Doc_Read', plan.source.id).value !== true ||
          guard.can$('Doc_Read', destination.id).value !== true ||
          guard.can$('Doc_Update', destination.id).value !== true
        ) {
          invalidate();
          status.textContent = unavailable();
          return;
        }
        const checked = validateLinkDestination(map, plan.spec.range);
        if (!validatePinnedRelation(plan.source, plan.spec) || checked.error) {
          invalidate();
          status.textContent = checked.error
            ? errorFor(checked.error)
            : invalid();
          return;
        }
        editSheet(map, () =>
          map.set(
            'link:' + checked.range,
            JSON.stringify({ ...plan.spec, range: checked.range })
          )
        );
        dialog.close();
      } catch {
        invalidate();
        status.textContent = unavailable();
      }
    };
    document.body.append(dialog);
    map.observe(invalidate);
    dialog.showModal();
    renderDatabases();
    void loadPages().catch(() => {});
  }
  return { open, dispose: () => closeDialog?.() };
}
