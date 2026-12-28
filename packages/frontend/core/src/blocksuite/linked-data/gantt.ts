import { html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { ref } from 'lit/directives/ref.js';
import { repeat } from 'lit/directives/repeat.js';

import {
  calculateSchedule,
  displayedScheduleTasks,
  formatDay,
  maxDuration,
  maxTasks,
  readTasks,
  resolveScheduleFields,
  safeTaskProgress,
  type ScheduleField,
  type ScheduleFields,
  scheduleFields,
  scheduleNumber,
  type ScheduleSource,
  todayDay,
} from './gantt-data';
import {
  blurScheduleInput,
  cancelScheduleInput,
  commitScheduleInput,
  markScheduleInput,
  syncScheduleInput,
} from './gantt-input';
import { label } from './labels';

const labels = {
  id: 'ganttId',
  title: 'title',
  start: 'ganttStart',
  duration: 'ganttDuration',
  dependencies: 'ganttDependencies',
  progress: 'ganttProgress',
  deadline: 'ganttDeadline',
  status: 'ganttStatus',
} as const;

export function renderSchedule(
  source: ScheduleSource,
  layout: 'gantt' | 'calendar' | 'kanban',
  configured: ScheduleFields | null | undefined,
  save: ((fields: ScheduleFields) => void) | undefined,
  filter: string,
  sourceKey = ''
) {
  const fields = resolveScheduleFields(source, configured);
  const inputTasks = readTasks(source, fields);
  const schedule = calculateSchedule(inputTasks, todayDay());
  const tasks = displayedScheduleTasks(inputTasks);
  const keyFor = new Map(tasks.map(task => [task.key, task]));
  const normalized = filter.trim().toLocaleLowerCase();
  const visible = new Set(
    tasks
      .filter(
        t =>
          !normalized ||
          [t.title, t.id, t.status].some(v =>
            v.toLocaleLowerCase().includes(normalized)
          )
      )
      .map(t => t.key)
  );
  const rows = source.rows
    .slice(0, maxTasks)
    .filter(row => visible.has(row.key));
  const dataRows = new Map(rows.map(r => [r.key, r]));
  const calculated = schedule.tasks.filter(t => visible.has(t.key));
  const extent = Math.max(1, schedule.finish - schedule.start);
  const pct = (d: number) => (100 * d) / extent;
  const edit = (rowKey: string, kind: ScheduleField) => {
    const field = fields[kind];
    const row = dataRows.get(rowKey);
    const value = row?.values.get(field ?? '') ?? '';
    if (!field || !row)
      return html`<span
        >${kind === 'title' ? (keyFor.get(rowKey)?.title ?? '—') : kind === 'id' ? (keyFor.get(rowKey)?.id ?? '—') : '—'}</span
      >`;
    const type =
      kind === 'start' || kind === 'deadline'
        ? 'date'
        : kind === 'duration' || kind === 'progress'
          ? 'number'
          : 'text';
    const normalized =
      type === 'number'
        ? scheduleNumber(value, kind === 'progress')
        : undefined;
    const shown =
      type === 'number'
        ? normalized === undefined
          ? ''
          : String(normalized)
        : value;
    const identity = JSON.stringify([
      sourceKey,
      rowKey,
      field,
      kind,
      source.fieldIdentity?.(rowKey, field),
    ]);
    const authority = source.authority?.(rowKey, field, kind);
    return html`<input
        aria-label=${label(labels[kind]) + ' · ' + (keyFor.get(rowKey)?.title ?? rowKey)}
        type=${type}
        min=${type === 'date' ? '0001-01-01' : type === 'number' ? 0 : ''}
        max=${type === 'date' ? '9999-12-31' : kind === 'progress' ? 100 : type === 'number' ? maxDuration : ''}
        step=${kind === 'duration' ? '1' : 'any'}
        ${ref(element => {
          if (
            element instanceof HTMLInputElement &&
            syncScheduleInput(element, identity, value, shown)
          )
            element.setCustomValidity('');
        })}
        ?readonly=${!source.canWrite?.(rowKey, field, kind)}
        @input=${(event: Event) => {
          const input = event.currentTarget as HTMLInputElement;
          input.setCustomValidity('');
          markScheduleInput(input);
        }}
        @change=${(event: Event) => {
          const input = event.currentTarget as HTMLInputElement;
          if (!input.validity.valid) {
            cancelScheduleInput(input);
            return;
          }
          void commitScheduleInput(
            input,
            identity,
            !!source.canWrite?.(rowKey, field, kind),
            (before, next) => source.write?.(rowKey, field, before, next, kind),
            () => {
              if (!input.isConnected) return;
              input.setCustomValidity(label('ganttConflict'));
              input.reportValidity();
            },
            !!source.fieldIdentity
          ).catch(() => {});
        }}
        @blur=${(event: Event) => blurScheduleInput(event.currentTarget as HTMLInputElement)}
        @keydown=${(event: KeyboardEvent) => {
          const input = event.currentTarget as HTMLInputElement;
          if (event.key === 'Escape') {
            input.setCustomValidity('');
            cancelScheduleInput(input);
            input.blur();
          } else if (event.key === 'Enter') input.blur();
        }}
      />
      ${
        type === 'number' && value.trim() && normalized === undefined
          ? html`<small class="gt-issues"
              >${label('ganttInvalid')} · ${value}</small
            >`
          : nothing
      }
      ${
        authority
          ? html`<label class="gt-authority" title=${label('ganttAuthority')}>
              <input
                type="checkbox"
                aria-label=${label('ganttAuthority') + ' · ' + label(labels[kind]) + ' · ' + (keyFor.get(rowKey)?.title ?? rowKey)}
                .checked=${live(authority.selected)}
                ?disabled=${!authority.editable}
                @change=${(event: Event) => {
                  const input = event.currentTarget as HTMLInputElement;
                  void Promise.resolve(
                    source.toggleAuthority?.(rowKey, field, kind)
                  )
                    .then(result => {
                      if (result === false && input.isConnected)
                        input.checked = authority.selected;
                    })
                    .catch(() => {
                      if (input.isConnected) input.checked = authority.selected;
                    });
                }}
              />
              ${label('ganttAuthority')}
            </label>`
          : nothing
      }`;
  };
  const settings = save
    ? html`<details class="gt-fields">
        <summary>${label('ganttFields')}</summary>
        <div>
          ${scheduleFields.map(
            kind => html`<label
              >${label(labels[kind])}
              <select
                @change=${(e: Event) => {
                  const next = (e.currentTarget as HTMLSelectElement).value;
                  save({ ...fields, [kind]: next });
                }}
              >
                <option value="" ?selected=${!fields[kind]}>—</option>
                ${source.fields.map(f => html`<option value=${f.id} ?selected=${fields[kind] === f.id} ?disabled=${fields[kind] !== f.id && Object.values(fields).includes(f.id)}>${f.name}</option>`)}
              </select>
            </label>`
          )}
        </div>
      </details>`
    : nothing;
  const issues = html`${
    schedule.issues.length
      ? html`<details class="gt-issues">
          <summary role="status">
            ${label('ganttIssues')} · ${schedule.issues.length}
          </summary>
          <ul>
            ${schedule.issues.map(
              i =>
                html`<li>
                  ${keyFor.get(i.key)?.title ?? i.key}
                  ${label(
                    {
                      duplicate: 'ganttDuplicate',
                      invalid: 'ganttInvalid',
                      cycle: 'ganttCycle',
                      missing: 'ganttMissingDependency',
                      blocked: 'ganttBlocked',
                      limit: 'ganttLimit',
                      range: 'ganttDateRange',
                    }[i.kind] as
                      | 'ganttDuplicate'
                      | 'ganttInvalid'
                      | 'ganttCycle'
                      | 'ganttMissingDependency'
                      | 'ganttBlocked'
                      | 'ganttLimit'
                      | 'ganttDateRange'
                  )}
                </li>`
            )}
          </ul>
        </details>`
      : nothing
  }`;
  const gantt = html`<div class="ld-scroll gt-chart">
    <div class="gt-heading">
      <b>${label('ganttTasks')}</b
      ><span
        >${formatDay(schedule.start)} → ${formatDay(schedule.finish)} ·
        ${extent} ${label('ganttDays')}</span
      >
    </div>
    ${repeat(
      calculated,
      t => t.key,
      task => html`<div class="gt-row">
        <span title=${task.title}>${task.title}</span>
        <div
          class="gt-track"
          title=${formatDay(task.earliest) + ' → ' + formatDay(task.finish)}
        >
          <div
            class="gt-bar"
            data-critical=${task.critical}
            data-milestone=${task.duration === 0}
            style=${'left:' + pct(task.earliest - schedule.start) + '%;width:' + pct(task.duration) + '%'}
          >
            <i style=${'width:' + task.progress + '%'}></i>
          </div>
        </div>
      </div>`
    )}
  </div>`;
  const calendarGroups = new Map<number, typeof calculated>();
  for (const task of calculated) {
    const group = calendarGroups.get(task.earliest) ?? [];
    group.push(task);
    calendarGroups.set(task.earliest, group);
  }
  const calendar = html`<div class="ld-scroll gt-cards">
    ${[...calendarGroups]
      .sort(([a], [b]) => a - b)
      .map(
        ([day, group]) => html`<article>
          <strong>${formatDay(day)}</strong>
          ${group.map(t => html`<div>${t.title} · ${formatDay(t.finish)} ${safeTaskProgress(t.progress) === undefined ? html`<small class="gt-issues">${label('ganttInvalid')}</small>` : html`<progress max="100" .value=${safeTaskProgress(t.progress)}></progress>`}</div>`)}
        </article>`
      )}
  </div>`;
  const statusGroups = new Map<string, typeof tasks>();
  for (const task of tasks.filter(t => visible.has(t.key))) {
    const status = task.status || label('emptyValue');
    const group = statusGroups.get(status) ?? [];
    group.push(task);
    statusGroups.set(status, group);
  }
  const kanban = html`<div class="gt-board">
    ${[...statusGroups].map(
      ([status, group]) => html`<article>
        <strong>${status}</strong>
        ${group.map(t => html`<div class="gt-card"><b>${t.title}</b>${edit(t.key, 'status')}${safeTaskProgress(t.progress) === undefined ? html`<small class="gt-issues">${label('ganttInvalid')}</small>` : html`<progress max="100" .value=${safeTaskProgress(t.progress)}></progress>`}</div>`)}
      </article>`
    )}
  </div>`;
  const byKey = new Map(calculated.map(t => [t.key, t]));
  return html`<section class="gt-panel">
    <div class="gt-summary">
      <span><b>${schedule.tasks.length}</b> ${label('ganttTasks')}</span>
      <span
        ><b>${schedule.progress.toFixed(0)}%</b> ${label('ganttProgress')}</span
      >
      <span
        ><b>${schedule.tasks.filter(t => t.critical).length}</b>
        ${label('ganttCritical')}</span
      >
      <span
        ><b>${schedule.tasks.filter(t => t.delayed > 0).length}</b>
        ${label('ganttDelay')}</span
      >
    </div>
    ${source.rows.length > maxTasks ? html`<p role="status" class="gt-issues">${label('ganttLimit')}</p>` : nothing}
    ${settings}${issues}
    ${layout === 'gantt' ? gantt : layout === 'calendar' ? calendar : kanban}
    <div class="ld-scroll gt-editor">
      <table>
        <thead>
          <tr>
            ${scheduleFields.map(kind => html`<th>${label(labels[kind])}</th>`)}
            <th>${label('ganttComputedStart')}</th>
            <th>${label('ganttFinish')}</th>
            <th>${label('ganttSlack')}</th>
            <th>${label('ganttDelay')}</th>
          </tr>
        </thead>
        <tbody>
          ${repeat(
            rows,
            r => r.key,
            ({ key }) => {
              const t = byKey.get(key);
              return html`<tr>
                ${scheduleFields.map(kind => html`<td>${edit(key, kind)}</td>`)}
                <td>${t ? formatDay(t.earliest) : '—'}</td>
                <td>${t ? formatDay(t.finish) : '—'}</td>
                <td>${t?.slack ?? '—'}</td>
                <td>${t?.delayed ?? '—'}</td>
              </tr>`;
            }
          )}
        </tbody>
      </table>
    </div>
    ${!rows.length ? html`<p>${label('noRows')}</p>` : nothing}
    ${
      source.add && !normalized && source.rows.length < maxTasks
        ? html`<button
            type="button"
            class="ld-add"
            @click=${() => {
              void Promise.resolve(source.add?.(fields)).catch(() => {});
            }}
          >
            ＋ ${label('add')}
          </button>`
        : nothing
    }
  </section>`;
}
