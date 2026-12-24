import { downloadBlob } from '@affine/core/utils/resource';
import { I18n } from '@affine/i18n';

import { chartPng, renderChart, svgFile } from './chart-image';
import type { ChartPoint, ChartSample, ChartSnapshot } from './chart-model';
import { sheetButton } from './controls';
import { quoteCsvField } from './csv';

function chartDialog(title: string, className = '') {
  const dialog = document.createElement('dialog');
  dialog.className = `spreadsheet-chart-dialog ${className}`.trim();
  dialog.setAttribute('aria-label', title);
  dialog.addEventListener('close', () => dialog.remove());
  const heading = document.createElement('h2');
  heading.textContent = title;
  dialog.append(heading);
  return dialog;
}

export function chartFileName(title: string) {
  return (
    title
      .replace(/[^\p{L}\p{N}_ -]/gu, '')
      .trim()
      .slice(0, 60) || I18n['com.affine.spreadsheet.chart.name']()
  );
}

export function openChartExport(
  snapshot: ChartSnapshot,
  hidden?: ReadonlySet<string>
) {
  const dialog = chartDialog(I18n['com.affine.spreadsheet.chart.export']());
  const background = document.createElement('select');
  const label = document.createElement('label');
  label.append(I18n['com.affine.spreadsheet.chart.background'](), background);
  for (const [value, text] of [
    ['white', I18n['com.affine.spreadsheet.chart.light']()],
    ['dark', I18n['com.affine.spreadsheet.chart.dark']()],
    ['transparent', I18n['com.affine.spreadsheet.chart.transparent']()],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    background.append(option);
  }
  const preview = document.createElement('div');
  preview.className = 'spreadsheet-chart-export-preview';
  const image = () =>
    renderChart(snapshot, {
      hidden,
      background: background.value as 'white' | 'dark' | 'transparent',
    });
  const refresh = () => preview.replaceChildren(image());
  background.onchange = refresh;
  refresh();
  const actions = document.createElement('div');
  actions.className = 'spreadsheet-chart-toolbar';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.className = 'spreadsheet-chart-status';
  const filename = chartFileName(snapshot.title);
  const exportAction = (title: string, action: () => void | Promise<void>) =>
    sheetButton(title, async () => {
      try {
        status.textContent = '';
        await action();
      } catch {
        status.textContent =
          I18n['com.affine.spreadsheet.chart.export-error']();
      }
    });
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    actions.append(
      exportAction(
        I18n['com.affine.spreadsheet.chart.copy-image'](),
        async () => {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': chartPng(image()) }),
          ]);
          status.textContent = I18n['com.affine.spreadsheet.chart.copied']();
        }
      )
    );
  }
  actions.append(
    exportAction(
      I18n['com.affine.spreadsheet.chart.download-png'](),
      async () => downloadBlob(await chartPng(image()), `${filename}.png`)
    ),
    exportAction(I18n['com.affine.spreadsheet.chart.download-svg'](), () =>
      downloadBlob(svgFile(image()), `${filename}.svg`)
    ),
    sheetButton(I18n['com.affine.spreadsheet.close'](), () => dialog.close())
  );
  dialog.append(label, preview, actions, status);
  document.body.append(dialog);
  dialog.showModal();
}

export function expandChart(
  snapshot: ChartSnapshot,
  visible: ReadonlySet<string>,
  referenceName: string
) {
  const dialog = chartDialog(
    snapshot.title || I18n['com.affine.spreadsheet.chart.name'](),
    'spreadsheet-chart-expanded'
  );
  const preview = document.createElement('div');
  preview.className = 'spreadsheet-chart-export-preview';
  const hidden = new Set(visible);
  const draw = () => {
    preview.replaceChildren(
      interactiveChart(
        snapshot,
        hidden,
        () => {
          const name = focusedLegend(preview);
          draw();
          restoreLegendFocus(preview, name);
        },
        referenceName,
        'theme'
      )
    );
  };
  draw();
  dialog.append(
    preview,
    sheetButton(I18n['com.affine.spreadsheet.close'](), () => dialog.close())
  );
  document.body.append(dialog);
  dialog.showModal();
}

function openDetails(
  point: ChartPoint,
  rows: ChartSample[],
  referenceName: string
) {
  const suffix = point.series ? ` · ${point.series}` : '';
  const dialog = chartDialog(
    I18n['com.affine.spreadsheet.chart.details']({
      label: point.label,
      series: suffix,
    }),
    'spreadsheet-chart-details'
  );
  const table = document.createElement('table');
  const columns = [
    referenceName,
    I18n['com.affine.spreadsheet.chart.category'](),
    ...(point.series === undefined
      ? []
      : [I18n['com.affine.spreadsheet.chart.series']()]),
    I18n['com.affine.spreadsheet.chart.value'](),
  ];
  const heading = table.createTHead().insertRow();
  for (const name of columns) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name;
    heading.append(cell);
  }
  const body = table.createTBody();
  const actions = document.createElement('div');
  actions.className = 'spreadsheet-chart-toolbar';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  const pageSize = 50;
  let page = 0;
  const previous = sheetButton(
    I18n['com.affine.spreadsheet.previous'](),
    () => {
      page--;
      refresh();
    }
  );
  const next = sheetButton(I18n['com.affine.spreadsheet.next'](), () => {
    page++;
    refresh();
  });
  function fields(row: ChartSample) {
    return [
      row.name || row.ref,
      row.label,
      ...(point.series === undefined ? [] : [row.series ?? '']),
      String(row.value ?? ''),
    ];
  }
  function refresh() {
    const first = page * pageSize;
    body.replaceChildren();
    for (const row of rows.slice(first, first + pageSize)) {
      const line = body.insertRow();
      for (const value of fields(row)) line.insertCell().textContent = value;
    }
    previous.disabled = !page;
    next.disabled = first + pageSize >= rows.length;
    status.textContent = I18n['com.affine.spreadsheet.chart.pagination']({
      first: String(first + 1),
      last: String(Math.min(first + pageSize, rows.length)),
      total: String(rows.length),
    });
  }
  actions.append(
    previous,
    next,
    sheetButton(I18n['com.affine.spreadsheet.chart.export-rows'](), () => {
      const csv = [columns, ...rows.map(fields)]
        .map(row => row.map(quoteCsvField).join(';'))
        .join('\r\n');
      return downloadBlob(
        new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
        `${chartFileName(point.label)}.csv`
      ).catch(() => {
        status.textContent =
          I18n['com.affine.spreadsheet.chart.export-error']();
      });
    }),
    sheetButton(I18n['com.affine.spreadsheet.close'](), () => dialog.close())
  );
  refresh();
  dialog.append(table, status, actions);
  document.body.append(dialog);
  dialog.showModal();
}

// Redrawing replaces the entire SVG. Only restore focus if the user was
// actually on a legend toggle, so pointer actions never steal keyboard focus.
export function focusedLegend(root: HTMLElement | DocumentFragment) {
  const active =
    root instanceof ShadowRoot ? root.activeElement : document.activeElement;
  return active?.matches('g[aria-pressed]') && root.contains(active)
    ? active.getAttribute('aria-label')
    : null;
}

export function restoreLegendFocus(root: ParentNode, name: string | null) {
  if (name === null) return;
  const entries = root.querySelectorAll<SVGElement>('g[aria-pressed]');
  [...entries]
    .find(entry => entry.getAttribute('aria-label') === name)
    ?.focus();
}

export function interactiveChart(
  snapshot: ChartSnapshot,
  hidden: Set<string>,
  refresh: () => void,
  referenceName: string,
  background?: 'theme'
) {
  return renderChart(snapshot, {
    background,
    hidden,
    onLegend(name) {
      if (hidden.has(name)) hidden.delete(name);
      else hidden.add(name);
      refresh();
    },
    onPoint(point) {
      const rows = snapshot.sources?.get(point);
      if (rows?.length) openDetails(point, rows, referenceName);
    },
  });
}
