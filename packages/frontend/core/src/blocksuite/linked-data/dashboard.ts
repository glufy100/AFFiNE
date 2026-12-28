import { I18n } from '@affine/i18n';
import { html, nothing, svg } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { nanoid } from 'nanoid';

import {
  colors,
  type DashboardData,
  dashboardRows,
  dashboardTileIncomplete,
  defaultTiles,
  displays,
  operations,
  type Point,
  pointsFor,
  type Tile,
} from './dashboard-data';
import { label } from './labels';
import type { LinkedProps } from './model';

const palettes = Object.keys(colors) as (keyof typeof colors)[];
const nameOf = (p: Point) => p.name || label('emptyValue');
const formatted = (value: number) =>
  value.toLocaleString(I18n.language, { maximumFractionDigits: 4 });
type Save = (tiles: Tile[]) => void;

function plot(tile: Tile, points: Point[]) {
  if (!points.length) return html`<p>${label('noValues')}</p>`;
  if (tile.display === 'metric')
    return html`<output>${formatted(points[0].value)}</output>`;
  const visible = points.slice(0, 50);
  const values = visible.map(p => p.value);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const extent = max - min || 1;
  const percent = (n: number) => (100 * (n - min)) / extent;
  const limit =
    points.length > visible.length
      ? html`<small>${label('groupsLimit')}</small>`
      : nothing;
  if (tile.display === 'bars')
    return html`<div class="dash-bars">
        ${visible.map(
          point => html`<div>
            <span title=${nameOf(point)}>${nameOf(point)}</span>
            <div class="dash-track">
              <i
                style=${'left:' + percent(Math.min(0, point.value)) + '%;width:' + (100 * Math.abs(point.value)) / extent + '%'}
              ></i>
            </div>
            <b>${formatted(point.value)}</b>
          </div>`
        )}
      </div>
      ${limit}`;
  const series = visible.map((point, index) => ({
    x: visible.length === 1 ? 150 : 8 + (index * 284) / (visible.length - 1),
    y: 110 - percent(point.value),
    ...point,
  }));
  const description = html`<details class="dash-values">
    <summary>${label('dataTable')}</summary>
    ${visible.map(p => html`<div>${nameOf(p)} <b>${formatted(p.value)}</b></div>`)}
  </details>`;
  if (tile.display === 'line')
    return html`<svg
        viewBox="0 0 300 120"
        role="img"
        aria-label=${label('line')}
      >
        <line
          x1="8"
          x2="292"
          y1=${110 - percent(0)}
          y2=${110 - percent(0)}
          stroke="currentColor"
          opacity=".3"
        />
        <polyline
          fill="none"
          stroke="var(--dash-color)"
          stroke-width="2.5"
          stroke-linejoin="round"
          points=${series.map(p => p.x + ',' + p.y).join(' ')}
        />
        ${series.map(p => svg`<circle cx=${p.x} cy=${p.y} r="3" fill="var(--dash-color)"><title>${nameOf(p)} · ${formatted(p.value)}</title></circle>`)}
      </svg>
      <div class="dash-axis">
        <span>${nameOf(visible[0])}</span
        ><span>${nameOf(visible[visible.length - 1])}</span>
      </div>
      ${description}${limit}`;
  // Include all categories in the denominator, even on a long dashboard.
  const total = points.reduce((sum, p) => sum + p.value, 0);
  if (!total || points.some(p => p.value < 0))
    return html`<p>${label('positiveOnly')}</p>`;
  const slices =
    points.length > 10
      ? [
          ...points.slice(0, 9),
          {
            name: label('more'),
            value: points.slice(9).reduce((sum, p) => sum + p.value, 0),
          },
        ]
      : points;
  let start = 0;
  const arcs = slices.map((p, i) => {
    const from = start;
    start += (p.value / total) * 100;
    const color =
      i === 0 ? 'var(--dash-color)' : 'hsl(' + i * 137.5 + ' 56% 55%)';
    return { ...p, color, range: color + ' ' + from + '% ' + start + '%' };
  });
  return html`<div class="dash-donut">
    <div
      class="dash-circle"
      style=${'background:conic-gradient(' + arcs.map(a => a.range).join(',') + ')'}
    ></div>
    <div>
      ${arcs.map(a => html`<div><i style=${'background:' + a.color}></i>${nameOf(a)} · ${formatted(a.value)}</div>`)}
    </div>
  </div>`;
}

function choice(
  title: string,
  selected: string,
  options: { id: string; name: string }[],
  change: (value: string) => void
) {
  return html`<label
    >${title}<select
      aria-label=${title}
      @change=${(event: Event) => change((event.currentTarget as HTMLSelectElement).value)}
    >
      ${!options.some(o => o.id === selected) ? html`<option value="" selected disabled>—</option>` : nothing}
      ${options.map(o => html`<option value=${o.id} .selected=${o.id === selected}>${o.name}</option>`)}
    </select></label
  >`;
}
const choices = (keys: ReadonlyArray<Parameters<typeof label>[0]>) =>
  keys.map(id => ({ id, name: label(id) }));

function settings(
  tile: Tile,
  fields: DashboardData['fields'],
  index: number,
  tiles: Tile[],
  save: Save
) {
  const patch = (changes: Partial<Tile>) =>
    save(
      tiles.map((item, i) => (i === index ? { ...tile, ...changes } : item))
    );
  const move = (step: number) => {
    const next = [...tiles];
    next.splice(index, 1);
    next.splice(index + step, 0, tile);
    save(next);
  };
  return html`<details class="dash-settings">
    <summary aria-label=${label('configure')} title=${label('configure')}>
      •••
    </summary>
    <div>
      <label
        >${label('tileName')}<input
          .value=${tile.title}
          maxlength="100"
          @change=${(e: Event) => patch({ title: (e.currentTarget as HTMLInputElement).value.trim() })}
      /></label>
      ${choice(label('tileType'), tile.display, choices(displays), value => patch({ display: value as Tile['display'] }))}
      ${choice(label('operation'), tile.operation, choices(operations), value => patch({ operation: value as Tile['operation'] }))}
      ${tile.operation !== 'count' ? choice(label('field'), tile.field, fields, field => patch({ field })) : nothing}
      ${tile.display !== 'metric' ? choice(label('category'), tile.group, fields, group => patch({ group })) : nothing}
      ${choice(label('color'), tile.color, choices(palettes), value => patch({ color: value as Tile['color'] }))}
      <label
        >${label('wide')}<input
          type="checkbox"
          .checked=${tile.wide}
          @change=${() => patch({ wide: !tile.wide })}
      /></label>
      <div class="ld-tools">
        <button
          type="button"
          aria-label=${label('previous')}
          title=${label('previous')}
          ?disabled=${!index}
          @click=${() => move(-1)}
        >
          ←
        </button>
        <button
          type="button"
          aria-label=${label('next')}
          title=${label('next')}
          ?disabled=${index === tiles.length - 1}
          @click=${() => move(1)}
        >
          →
        </button>
        <button
          type="button"
          @click=${() => save(tiles.filter((_, i) => index !== i))}
        >
          ${label('removeTile')}
        </button>
      </div>
    </div>
  </details>`;
}

export function renderDashboard(
  data: DashboardData,
  props: LinkedProps,
  save?: Save
) {
  const rows = dashboardRows(data, props.filter, props.order);
  const defaults = defaultTiles(data);
  const tiles = props.tiles ?? defaults;
  const names = new Map(data.fields.map(f => [f.id, f.name]));
  const add = (example: Tile) => {
    const id = nanoid();
    save?.([...tiles, { ...example, id }]);
  };
  return html`<div class="dash-grid">
      ${repeat(
        tiles,
        tile => tile.id,
        (tile, index) => {
          const field = tile.operation === 'count' ? '' : names.get(tile.field);
          const group = tile.display === 'metric' ? '' : names.get(tile.group);
          const title =
            tile.title ||
            [label(tile.operation), field, group].filter(Boolean).join(' · ');
          return html`<article
            class=${tile.wide ? 'dash-wide' : ''}
            style=${'--dash-color:' + (colors[tile.color] ?? colors.blue)}
            aria-label=${title}
          >
            <strong>${title}</strong>
            ${save ? settings(tile, data.fields, index, tiles, save) : nothing}
            ${field === undefined || group === undefined ? html`<p>${label('missingField')}</p>` : dashboardTileIncomplete(tile, data, rows, props.filter) ? html`<p role="status">${I18n['com.affine.spreadsheet.pinned-incomplete']()}</p>` : plot(tile, pointsFor(tile, rows))}
          </article>`;
        }
      )}
    </div>
    ${
      save
        ? html`<div class="ld-tools">
            <button type="button" @click=${() => add(defaults[1])}>
              ＋ ${label('addMetric')}
            </button>
            <button type="button" @click=${() => add(defaults[2])}>
              ＋ ${label('addPlot')}
            </button>
          </div>`
        : nothing
    }`;
}
