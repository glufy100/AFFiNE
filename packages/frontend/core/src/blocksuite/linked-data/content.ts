import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type {
  DatabaseBlockModel,
  ListBlockModel,
  TableBlockModel,
} from '@blocksuite/affine/model';
import type { BlockModel } from '@blocksuite/affine/store';
import { LockIcon, UnlockIcon } from '@blocksuite/icons/lit';
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { ref } from 'lit/directives/ref.js';
import { repeat } from 'lit/directives/repeat.js';

import {
  type Column,
  displayValue,
  filterRows,
  localDate,
  options,
} from './data';
import {
  captureDatabaseAuthority,
  captureDatabaseProperty,
  captureDatabaseTitle,
} from './database-write';
import { label } from './labels';
import type { LinkedProps } from './model';
import { commitLiveInput, syncLiveInput } from './sync-input';
import {
  captureSyncCell,
  captureSyncText,
  captureTodoChecked,
} from './sync-write';

type CanWrite = () => boolean;
type Authorize = () => Promise<boolean>;

function textField(
  name: string,
  edit: ReturnType<typeof captureSyncText>,
  authorize: Authorize,
  multiline = false,
  authorityEnabled = false
) {
  type Input = HTMLInputElement | HTMLTextAreaElement;
  const attach = (element: Element | undefined) => {
    if (
      !(
        element instanceof HTMLInputElement ||
        element instanceof HTMLTextAreaElement
      )
    )
      return;
    if (syncLiveInput(element, edit.identity, edit.value))
      element.setCustomValidity('');
  };
  const input = (event: Event) => {
    const target = event.currentTarget as Input;
    target.setCustomValidity('');
    void commitLiveInput(
      target,
      edit.identity,
      async () => edit.writable() && (await authorize()),
      edit.write,
      () => {
        target.setCustomValidity(label('ganttConflict'));
        target.reportValidity();
      },
      edit.read
    ).catch(() => {});
  };
  const field = multiline
    ? html`<textarea
        aria-label=${name}
        rows=${Math.min(16, Math.max(2, edit.value.split('\n').length))}
        ${ref(attach)}
        title=${edit.locked ? label(edit.aliasSelected ? 'ganttAuthority' : edit.aliasOwned ? 'paragraphAliasLocked' : 'nativeSourceOnly') : name}
        ?readonly=${!edit.writable()}
        @input=${input}
      ></textarea>`
    : html`<input
        aria-label=${name}
        ${ref(attach)}
        title=${edit.locked ? label(edit.aliasSelected ? 'ganttAuthority' : edit.aliasOwned ? 'paragraphAliasLocked' : 'nativeSourceOnly') : name}
        ?readonly=${!edit.writable()}
        @input=${input}
      />`;
  const nativeControl =
    authorityEnabled && edit.lockEditable()
      ? html`<span class="ld-native-source-field"
          >${field}<button
            type="button"
            class="ld-native-source-lock"
            aria-pressed=${edit.locked}
            aria-label=${label(edit.locked ? 'nativeSourceRelease' : 'nativeSourceOnly') + ' · ' + name}
            title=${label(edit.locked ? 'nativeSourceRelease' : 'nativeSourceOnly')}
            @click=${async () => {
              if (await authorize()) edit.toggleNativeLock();
            }}
          >
            ${edit.locked ? LockIcon({ width: '16px', height: '16px' }) : UnlockIcon({ width: '16px', height: '16px' })}
          </button></span
        >`
      : field;
  return authorityEnabled && edit.aliasEligible
    ? html`<div>
        ${nativeControl}<button
          type="button"
          aria-pressed=${edit.aliasSelected}
          ?disabled=${edit.locked && !edit.aliasSelected}
          title=${label('ganttAuthority')}
          @click=${async () => {
            if (await authorize()) edit.toggleAliasLock();
          }}
        >
          ${edit.aliasSelected ? label('todoAuthorityRelease') : label('ganttAuthority')}
        </button>
      </div>`
    : nativeControl;
}

function renderTable(
  table: TableBlockModel,
  canWrite: CanWrite,
  authorize: Authorize,
  authorityEnabled: boolean
) {
  const order = (a: { order: string }, b: { order: string }) =>
    a.order === b.order ? 0 : a.order < b.order ? -1 : 1;
  const rows = Object.values(table.props.rows).sort(order);
  const columns = Object.values(table.props.columns).sort(order);
  return html`<div class="ld-scroll">
    <table>
      <tbody>
        ${repeat(
          rows,
          r => r.rowId,
          ({ rowId }, i) => html`<tr>
            ${repeat(
              columns,
              c => c.columnId,
              ({ columnId }, j) => html`<td>
                ${textField(label('cell') + ' ' + (i + 1) + ', ' + (j + 1), captureSyncCell(table, rowId, columnId, canWrite), authorize, false, authorityEnabled)}
              </td>`
            )}
          </tr>`
        )}
      </tbody>
    </table>
  </div>`;
}

// Pending checkbox edits must not update the DOM of a replacement source.
const todoIdentities = new WeakMap<Element, string>();

export function renderSync(
  block: BlockModel,
  canWrite: CanWrite,
  authorize: Authorize,
  writer?: string,
  authorityEnabled = false
) {
  if (block.flavour === 'affine:table')
    return renderTable(
      block as TableBlockModel,
      canWrite,
      authorize,
      authorityEnabled
    );
  const list =
    block.flavour === 'affine:list' ? (block as ListBlockModel) : undefined;
  const edit =
    list?.props.type === 'todo'
      ? captureTodoChecked(list, canWrite, writer)
      : undefined;
  const todo = edit
    ? html`<input
        type="checkbox"
        aria-label=${label('synced')}
        title=${edit.authority && !edit.selected ? label('todoAuthorityLocked') : label('synced')}
        ${ref(element => {
          if (
            element instanceof HTMLInputElement &&
            todoIdentities.get(element) !== edit.identity
          ) {
            todoIdentities.set(element, edit.identity);
            element.disabled = !edit.writable();
          }
        })}
        .checked=${live(edit.value)}
        ?disabled=${!edit.writable()}
        @change=${async (e: Event) => {
          const input = e.currentTarget as HTMLInputElement;
          const next = input.checked;
          input.disabled = true;
          const authorized = edit.writable() && (await authorize());
          const current = () =>
            input.isConnected && todoIdentities.get(input) === edit.identity;
          if (!current()) return;
          if (authorized) edit.write(next);
          // Read after fresh authorization only, even if the expected value
          // changed concurrently or the native object was removed.
          const fresh = authorized ? edit.read() : undefined;
          input.checked = fresh ?? false;
          input.disabled = fresh === undefined || !edit.writable();
        }}
      />`
    : nothing;
  return html`<div class="ld-text" data-code=${block.flavour === 'affine:code'}>
    ${todo}
    ${
      edit && authorityEnabled
        ? html`<button
            type="button"
            aria-pressed=${edit.selected}
            ?disabled=${!edit.editable()}
            title=${edit.authority && !edit.selected ? label('todoAuthorityLocked') : label('ganttAuthority')}
            @click=${async () => {
              if (await authorize()) edit.toggleAuthority();
            }}
          >
            ${edit.selected ? label('todoAuthorityRelease') : label('ganttAuthority')}
          </button>`
        : nothing
    }
    ${block.text ? textField(label('text'), captureSyncText(block, canWrite, authorityEnabled ? writer : undefined), authorize, true, authorityEnabled) : nothing}
  </div>`;
}

function databaseCell(
  db: DatabaseBlockModel,
  data: DatabaseBlockDataSource,
  row: string,
  column: Column,
  canWrite: CanWrite,
  authorize: Authorize,
  writer: string,
  enableAuthority: boolean
) {
  const { id, type, name } = column;
  const value = data.cellValueGet(row, id);
  const edit = captureDatabaseProperty(db, row, id, canWrite, writer, data);
  const writable = edit.writable;
  const authority = enableAuthority
    ? captureDatabaseAuthority(db, row, id, writer, canWrite)
    : undefined;
  const control = authority
    ? html`<span title=${label('ganttAuthority')}>
        <input
          type="checkbox"
          aria-label=${label('ganttAuthority') + ' · ' + name}
          .checked=${live(authority.selected)}
          ?disabled=${!authority.writable()}
          @change=${async (event: Event) => {
            const input = event.currentTarget as HTMLInputElement;
            if (
              (!(await authorize()) || !authority.toggle()) &&
              input.isConnected
            )
              input.checked = authority.selected;
          }}
        />
        ${label('ganttAuthority')}
      </span>`
    : nothing;
  const set = async (next: unknown) =>
    writable() && (await authorize()) && edit.write(next);
  const change = async (event: Event) => {
    const input = event.currentTarget as HTMLInputElement;
    let next: unknown = input.value;
    if (type === 'checkbox') next = input.checked;
    else if (type === 'number') next = input.value ? input.valueAsNumber : null;
    else if (type === 'progress') next = input.value ? input.valueAsNumber : 0;
    else if (type === 'date')
      next = input.value ? new Date(input.value + 'T00:00:00').getTime() : null;
    else if (type === 'select') next = input.value || null;
    if (!(await set(next)) && input.isConnected) {
      // Never restore a value captured before read access might have been revoked.
      if (input.type === 'checkbox') input.checked = false;
      else input.value = '';
    }
  };
  if (type === 'checkbox')
    return html`<input
        aria-label=${name}
        type="checkbox"
        .checked=${live(!!value)}
        ?disabled=${!writable()}
        @change=${change}
      />${control}`;
  if (type === 'select')
    return html`<select
      aria-label=${name}
      ?disabled=${!writable()}
      @change=${change}
    >
      <option value="" ?selected=${!value}>—</option>
      ${options(column).map(option => html`<option value=${option.id} ?selected=${value === option.id}>${option.value}</option>`)}
    </select>`;
  if (type === 'multi-select' && Array.isArray(value)) {
    const choices = options(column);
    const selected = displayValue(column, value) || '—';
    if (!writable() || !choices.length) return html`<span>${selected}</span>`;
    const toggle = async (choice: string, event: Event) => {
      const checked = (event.currentTarget as HTMLInputElement).checked;
      if (!writable() || !(await authorize())) return;
      // Capture again after authorization: this operation applies just one
      // tag, rather than replacing tags edited elsewhere since opening.
      const latest = captureDatabaseProperty(
        db,
        row,
        id,
        canWrite,
        writer,
        data
      );
      if (!Array.isArray(latest.value)) return;
      const ids = new Set(latest.value);
      if (checked) ids.add(choice);
      else ids.delete(choice);
      latest.write([...ids]);
    };
    return html`<details class="ld-tags">
      <summary aria-label=${name}>${selected}</summary>
      ${choices.map(
        choice => html`<label>
          <input
            type="checkbox"
            .checked=${live(value.includes(choice.id))}
            @change=${(event: Event) => toggle(choice.id, event)}
          />
          ${choice.value}
        </label>`
      )}
    </details>`;
  }
  if (
    ['rich-text', 'number', 'progress', 'date', 'text', 'link'].includes(type)
  ) {
    const current = type === 'date' ? localDate(value) : String(value ?? '');
    return html`<input
        aria-label=${name}
        type=${type === 'rich-text' || type === 'link' ? 'text' : type === 'progress' ? 'number' : type}
        step="any"
        .value=${live(current)}
        ?readonly=${!writable()}
        @change=${change}
      />${control}`;
  }
  return html`<span>${displayValue(column, value)}</span>`;
}

export type TitleSaveStatus = { attempted: boolean; failed: boolean };
export type TitleDraft = {
  db: DatabaseBlockModel;
  expected: string;
  value: string;
};
export function renderDatabase(
  db: DatabaseBlockModel,
  settings: LinkedProps,
  canWrite: CanWrite,
  authorize: Authorize,
  writer: string,
  titleDrafts: Map<string, TitleDraft>,
  titleSave: TitleSaveStatus,
  persist: () => Promise<void>,
  refresh: () => void,
  enableAuthority: boolean
) {
  const data = new DatabaseBlockDataSource(db);
  const columns = db.props.columns.filter(
    c => c.type !== 'title' && c.type !== 'type'
  );
  const records = db.children.map(row => ({
    id: row.id,
    title: row.text?.toString() ?? '',
    values: columns.map(column =>
      displayValue(column, data.cellValueGet(row.id, column.id))
    ),
  }));
  const rows = filterRows(records, settings.filter, settings.order);
  const writable = () => canWrite() && !db.store.readonly;
  const title = (rowId: string) => {
    const edit = captureDatabaseTitle(db, rowId, writable);
    const existing = titleDrafts.get(rowId);
    const draft = existing?.db === db ? existing : undefined;
    const change = (event: Event) => {
      const input = event.currentTarget as HTMLInputElement;
      if (!edit.writable()) return;
      const latest = titleDrafts.get(rowId);
      if (latest?.db === db) {
        latest.value = input.value;
        return;
      }
      const pending = { db, expected: edit.value, value: input.value };
      if (!titleDrafts.size) titleSave.failed = false;
      titleSave.attempted = true;
      titleDrafts.set(rowId, pending);
      refresh();
      void (async () => {
        let saved = false;
        try {
          while (titleDrafts.get(rowId) === pending) {
            if (!(await authorize()) || titleDrafts.get(rowId) !== pending)
              return;
            const current = captureDatabaseTitle(db, rowId, writable);
            if (current.value !== pending.expected || !current.writable())
              return;
            const value = pending.value;
            if (!current.write(value)) return;
            pending.expected = value;
            // The Yjs transaction updates other views immediately, but the
            // worker storage write is asynchronous. Keep the draft visibly
            // pending until actual local durability has been acknowledged.
            await persist();
            if (value === pending.value) {
              saved = true;
              return;
            }
          }
        } finally {
          if (titleDrafts.get(rowId) === pending) {
            titleDrafts.delete(rowId);
            if (!saved) titleSave.failed = true;
            refresh();
          }
        }
      })().catch(() => {
        /* Source inaccessible: no delayed write. */
      });
    };
    return html`<input
      aria-label=${label('title')}
      .value=${live(draft?.value ?? edit.value)}
      ?readonly=${!edit.writable()}
      @input=${change}
    />`;
  };
  const add = async () => {
    if (!writable() || !(await authorize()) || !writable()) return;
    data.rowAdd('end');
  };
  const content =
    settings.layout === 'table'
      ? html` <div class="ld-scroll">
          <table>
            <thead>
              <tr>
                <th>${label('title')}</th>
                ${columns.map(c => html`<th>${c.name}</th>`)}
              </tr>
            </thead>
            <tbody>
              ${repeat(
                rows,
                r => r.id,
                r =>
                  html`<tr>
                    <td>${title(r.id)}</td>
                    ${columns.map(c => html`<td>${databaseCell(db, data, r.id, c, canWrite, authorize, writer, enableAuthority)}</td>`)}
                  </tr>`
              )}
            </tbody>
          </table>
        </div>`
      : html`<div
          class=${settings.layout === 'gallery' ? 'ld-gallery' : 'ld-list'}
        >
          ${repeat(
            rows,
            r => r.id,
            r => html`<article>
              <div class="ld-name">${title(r.id)}</div>
              ${columns.map(c => html`<label><span>${c.name}</span>${databaseCell(db, data, r.id, c, canWrite, authorize, writer, enableAuthority)}</label>`)}
            </article>`
          )}
        </div>`;
  const saveState = titleDrafts.size
    ? 'saving'
    : titleSave.failed
      ? 'error'
      : titleSave.attempted
        ? 'saved'
        : 'idle';
  return html`${content}
    <span
      class="ld-save-state"
      role="status"
      data-title-save-state=${saveState}
    >
      ${saveState === 'saving' ? label('titleSaving') : saveState === 'saved' ? label('titleSaved') : saveState === 'error' ? label('titleSaveFailed') : nothing}
    </span>
    ${!rows.length ? html`<p>${label('noRows')}</p>` : nothing}
    ${writable() && !settings.filter.trim() ? html`<button type="button" class="ld-add" @click=${add}>＋ ${label('add')}</button>` : nothing}`;
}
