import { DatabaseBlockDataSource } from '@blocksuite/affine/blocks/database';
import type {
  DatabaseBlockModel,
  ListBlockModel,
  TableBlockModel,
} from '@blocksuite/affine/model';
import { type BlockModel, Text } from '@blocksuite/affine/store';
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';

import {
  type Column,
  displayValue,
  filterRows,
  localDate,
  options,
  patchText,
} from './data';
import {
  captureDatabaseProperty,
  captureDatabaseTitle,
} from './database-write';
import { label } from './labels';
import type { LinkedProps } from './model';

type CanWrite = () => boolean;
type Authorize = () => Promise<boolean>;

function textField(
  name: string,
  text: Text,
  canWrite: CanWrite,
  multiline = false
) {
  const before = text.toString();
  const edit = (event: Event) => {
    if (canWrite())
      patchText(text, before, (event.currentTarget as HTMLInputElement).value);
  };
  return multiline
    ? html`<textarea
        aria-label=${name}
        rows=${Math.min(16, Math.max(2, before.split('\n').length))}
        .value=${live(before)}
        ?readonly=${!canWrite()}
        @input=${edit}
      ></textarea>`
    : html`<input
        aria-label=${name}
        .value=${live(before)}
        ?readonly=${!canWrite()}
        @input=${edit}
      />`;
}

function renderTable(table: TableBlockModel, canWrite: CanWrite) {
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
          ({ rowId }, i) => html` <tr>
            ${repeat(
              columns,
              c => c.columnId,
              ({ columnId }, j) => {
                const key = rowId + ':' + columnId;
                const name = label('cell') + ' ' + (i + 1) + ', ' + (j + 1);
                const text = table.props.cells[key]?.text;
                const writable = () =>
                  canWrite() &&
                  !!table.props.rows[rowId] &&
                  !!table.props.columns[columnId] &&
                  table.props.cells[key]?.text === text;
                return html`<td>
                  ${
                    text
                      ? textField(name, text, writable)
                      : html`<input
                          aria-label=${name}
                          ?readonly=${!writable()}
                          @change=${(e: Event) => {
                            const value = (e.currentTarget as HTMLInputElement)
                              .value;
                            if (value && writable())
                              table.props.cells[key] = {
                                text: new Text(value),
                              };
                          }}
                        />`
                  }
                </td>`;
              }
            )}
          </tr>`
        )}
      </tbody>
    </table>
  </div>`;
}

export function renderSync(block: BlockModel, canWrite: CanWrite) {
  if (block.flavour === 'affine:table')
    return renderTable(block as TableBlockModel, canWrite);
  const list =
    block.flavour === 'affine:list' ? (block as ListBlockModel) : undefined;
  const todo =
    list?.props.type === 'todo'
      ? html`<input
          type="checkbox"
          aria-label=${label('synced')}
          .checked=${live(list.props.checked)}
          ?disabled=${!canWrite()}
          @change=${(e: Event) => {
            if (canWrite())
              list.store.updateBlock(list, {
                checked: (e.currentTarget as HTMLInputElement).checked,
              });
          }}
        />`
      : nothing;
  return html`<div class="ld-text" data-code=${block.flavour === 'affine:code'}>
    ${todo}
    ${block.text ? textField(label('text'), block.text, canWrite, true) : nothing}
  </div>`;
}

function databaseCell(
  db: DatabaseBlockModel,
  data: DatabaseBlockDataSource,
  row: string,
  column: Column,
  canWrite: CanWrite,
  authorize: Authorize,
  writer: string
) {
  const { id, type, name } = column;
  const value = data.cellValueGet(row, id);
  const edit = captureDatabaseProperty(db, row, id, canWrite, writer, data);
  const writable = edit.writable;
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
    />`;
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
    />`;
  }
  return html`<span>${displayValue(column, value)}</span>`;
}

export function renderDatabase(
  db: DatabaseBlockModel,
  settings: LinkedProps,
  canWrite: CanWrite,
  authorize: Authorize,
  writer: string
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
    const change = async (event: Event) => {
      const input = event.currentTarget as HTMLInputElement;
      const value = input.value;
      if ((!(await authorize()) || !edit.write(value)) && input.isConnected)
        input.value = '';
    };
    return html`<input
      aria-label=${label('title')}
      .value=${live(edit.value)}
      ?readonly=${!edit.writable()}
      @change=${change}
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
                    ${columns.map(c => html`<td>${databaseCell(db, data, r.id, c, canWrite, authorize, writer)}</td>`)}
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
              ${columns.map(c => html`<label><span>${c.name}</span>${databaseCell(db, data, r.id, c, canWrite, authorize, writer)}</label>`)}
            </article>`
          )}
        </div>`;
  return html`${content}
  ${!rows.length ? html`<p>${label('noRows')}</p>` : nothing}
  ${writable() && !settings.filter.trim() ? html`<button type="button" class="ld-add" @click=${add}>＋ ${label('add')}</button>` : nothing}`;
}
