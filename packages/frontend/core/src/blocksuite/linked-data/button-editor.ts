import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';

import {
  type Action,
  actionKinds,
  type ButtonConfig,
  hasNewRow,
  maxActions,
} from './actions';
import { rowTitle, statuses, values } from './button-runner';
import { label } from './labels';

type Choice = { id: string; value: string };
type Kind = Action['kind'];
const input = (e: Event) => (e.currentTarget as HTMLInputElement).value;
const choices = (names: readonly Parameters<typeof label>[0][]) =>
  names.map(id => ({ id, value: label(id) }));

export function starter(kind: Kind, db?: DatabaseBlockModel): Action {
  const database = db?.id ?? '';
  switch (kind) {
    case 'pageAction':
      return {
        kind,
        title: label('meeting') + ' · {{date}}',
        body: label('meetingBody'),
      };
    case 'insertAction':
      return { kind, body: '- [ ] ' + label('task') };
    case 'rowAction':
      return { kind, database, title: label('task') };
    case 'statusAction':
      return { kind, database, row: '', column: '', value: '' };
  }
}

function select(
  name: string,
  value: string,
  items: Choice[],
  set: (value: string) => void
) {
  return html`<label
    >${name}
    <select aria-label=${name} @change=${(e: Event) => set(input(e))}>
      ${!items.some(i => i.id === value) ? html`<option value="" selected disabled>${label('choose')}</option>` : nothing}
      ${items.map(item => html`<option .selected=${value === item.id} value=${item.id}>${item.value}</option>`)}
    </select>
  </label>`;
}
function field(
  name: string,
  value: string,
  set: (v: string) => void,
  multi = false,
  limit = 200
) {
  return html`<label
    >${name}
    ${
      multi
        ? html`<textarea
            rows="5"
            maxlength="6000"
            aria-label=${name}
            .value=${live(value)}
            @input=${(e: Event) => set(input(e))}
          ></textarea>`
        : html`<input
            maxlength=${limit}
            aria-label=${name}
            .value=${live(value)}
            @input=${(e: Event) => set(input(e))}
          />`
    }
  </label>`;
}

function targets(
  action: Extract<Action, { database: string }>,
  index: number,
  actions: Action[],
  sources: DatabaseBlockModel[],
  save: (a: Action) => void
) {
  if (!sources.length) return html`<p>${label('noTarget')}</p>`;
  const db = sources.find(item => item.id === action.database);
  const database = select(
    label('targetDatabase'),
    action.database,
    sources.map(d => ({
      id: d.id,
      value: d.props.title.toString() || label('empty'),
    })),
    id =>
      save(
        action.kind === 'rowAction'
          ? { ...action, database: id }
          : { ...action, database: id, column: '', row: '', value: '' }
      )
  );
  if (action.kind === 'rowAction')
    return html`${database}${field(label('rowTitle'), action.title, title => save({ ...action, title }))}`;
  if (!db) return database;
  const columns = statuses(db);
  if (!columns.length)
    return html`${database}
      <p>${label('noStatus')}</p>`;
  const column = columns.find(c => c.id === action.column);
  const rows = db.children.map((r, i) => ({
    id: r.id,
    value: rowTitle(db, i),
  }));
  if (hasNewRow(actions, index, db.id))
    rows.unshift({ id: '', value: label('newRow') });
  // The empty string is the incomplete draft state. Only an explicit choice
  // of the new row is stored as null in the action.
  return html`${database}
  ${select(
    label('targetRow'),
    action.row === null ? 'new' : action.row ? 'id:' + action.row : '',
    rows.map(r => ({ ...r, id: r.id ? 'id:' + r.id : 'new' })),
    v => save({ ...action, row: v === 'new' ? null : v.slice(3) })
  )}
  ${select(
    label('property'),
    action.column,
    columns.map(c => ({ id: c.id, value: c.name })),
    column => save({ ...action, column, value: '' })
  )}
  ${column ? select(label('newValue'), action.value, values(column), value => save({ ...action, value })) : nothing}`;
}

export function editor(
  draft: ButtonConfig,
  sources: DatabaseBlockModel[],
  update: (config: ButtonConfig) => void
) {
  const { actions } = draft;
  const change = (patch: Partial<ButtonConfig>) =>
    update({ ...draft, ...patch });
  const add = (action: Action) => change({ actions: [...actions, action] });
  return html`<div class="ab-fields">
      ${field(label('buttonName'), draft.name, name => change({ name }), false, 80)}
      ${select(label('color'), draft.color, choices(['blue', 'teal', 'purple', 'orange']), color => change({ color: color as ButtonConfig['color'] }))}
    </div>
    ${
      !actions.length
        ? html`<div class="ld-tools">
            <strong>${label('presets')}</strong>
            ${(['meeting', 'daily'] as const).map(key => html`<button type="button" @click=${() => change({ name: draft.name || label(key), actions: [{ kind: 'pageAction', title: label(key) + ' · {{date}}', body: label(key === 'daily' ? 'dailyBody' : 'meetingBody') }] })}>${label(key)}</button>`)}
            <button
              type="button"
              @click=${() => change({ name: draft.name || label('task'), actions: [starter('insertAction')] })}
            >
              ${label('task')}
            </button>
          </div>`
        : nothing
    }
    ${actions.map((action, i) => {
      const save = (next: Action) =>
        change({ actions: actions.map((item, k) => (i === k ? next : item)) });
      const move = (j: number) => {
        const next = actions.slice();
        [next[i], next[j]] = [next[j], next[i]];
        change({ actions: next });
      };
      return html`<div class="ab-step">
        <div class="ld-tools">
          <strong
            >${i + 1}.
            ${select(label('action'), action.kind, choices(actionKinds), kind => save(starter(kind as Kind, sources[0])))}</strong
          >
          <button
            type="button"
            aria-label=${label('previous')}
            ?disabled=${!i}
            @click=${() => move(i - 1)}
          >
            ↑
          </button>
          <button
            type="button"
            aria-label=${label('next')}
            ?disabled=${i === actions.length - 1}
            @click=${() => move(i + 1)}
          >
            ↓
          </button>
          <button
            type="button"
            @click=${() => change({ actions: actions.filter((_, k) => k !== i) })}
          >
            ${label('removeAction')}
          </button>
        </div>
        <div class="ab-fields">
          ${
            'database' in action
              ? targets(action, i, actions, sources, save)
              : html` ${action.kind === 'pageAction' ? field(label('pageTitle'), action.title, title => save({ ...action, title })) : nothing}
                ${field(label('body'), action.body, body => save({ ...action, body }), true)}`
          }
        </div>
      </div>`;
    })}
    ${
      actions.length < maxActions
        ? html`<div class="ld-tools">
            <strong>${label('addAction')}</strong>
            ${actionKinds.map(kind => html`<button type="button" @click=${() => add(starter(kind, sources[0]))}>＋ ${label(kind)}</button>`)}
          </div>`
        : html`<p>${label('actionLimit')}</p>`
    }
    <p>
      <code>{{date}}</code> ${label('dateVar')} ·
      <code>{{time}}</code> ${label('timeVar')} ·
      <code>{{page}}</code> ${label('pageVar')}<br />${label('templateHint')}
    </p>`;
}
