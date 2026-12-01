import { downloadBlob } from '@affine/core/utils/resource';
import { nanoid } from 'nanoid';

import { removeCanvasChart } from './canvas-charts';
import { chartPng, renderChart, svgFile } from './chart-image';
import {
  chartFile,
  type ChartOptions,
  chartPointLimit,
  chartPrefix,
  chartRange,
  chartRangeLength,
  chartsIn,
  chartSnapshot,
  type ChartType,
  chartTypes,
  parseChartFile,
  type SheetChart,
} from './chart-model';
import type { SheetMap } from './model';

export type InsertChartImage = (image: Blob, caption: string) => Promise<void>;

export function mountChartPanel(
  map: SheetMap,
  readonly: boolean,
  calculate: (address: string) => string,
  insertImage?: InsertChartImage,
  placeChart?: (key: string) => void
) {
  function button(label: string, action: () => void) {
    const node = document.createElement('button');
    node.className = 'spreadsheet-action';
    node.type = 'button';
    node.textContent = label;
    node.onclick = action;
    return node;
  }

  const panel = document.createElement('details');
  panel.className = 'spreadsheet-charts';
  const summary = document.createElement('summary');
  const content = document.createElement('div');
  content.className = 'spreadsheet-chart-content';
  const toolbar = document.createElement('div');
  toolbar.className = 'spreadsheet-chart-toolbar';
  const list = document.createElement('div');
  list.className = 'spreadsheet-chart-list';
  const status = document.createElement('p');
  status.className = 'spreadsheet-chart-status';
  status.setAttribute('role', 'status');
  panel.append(summary, content);
  const form = document.createElement('form');
  form.className = 'spreadsheet-chart-form';
  form.hidden = true;

  let editing: string | undefined;
  function showForm(key?: string, options?: ChartOptions) {
    editing = key;
    title.value = options?.title ?? '';
    type.value = options?.type ?? 'bar';
    labels.value = options?.labels ?? 'A2:A6';
    values.value = options?.values ?? 'B2:B6';
    form.hidden = false;
    status.textContent = '';
    title.focus();
  }

  function field(text: string, control: HTMLInputElement | HTMLSelectElement) {
    const label = document.createElement('label');
    label.append(text, control);
    form.append(label);
  }

  const title = document.createElement('input');
  title.maxLength = 120;
  title.placeholder = 'Ex. Budget par mois';
  field('Titre', title);
  const type = document.createElement('select');
  for (const [value, label] of Object.entries(chartTypes)) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    type.append(option);
  }
  field('Type', type);
  const labels = document.createElement('input');
  labels.maxLength = chartRangeLength;
  labels.placeholder = 'A2:A6';
  field('Libellés', labels);
  const values = document.createElement('input');
  values.maxLength = chartRangeLength;
  values.required = true;
  values.placeholder = 'B2:B6';
  field('Valeurs', values);
  for (const input of [labels, values]) {
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
  }
  const save = button('Enregistrer', () => undefined);
  save.type = 'submit';
  form.append(
    save,
    button('Annuler', () => {
      form.hidden = true;
      editing = undefined;
      status.textContent = '';
    })
  );

  function store(chart: SheetChart, key = chartPrefix + nanoid()) {
    if (!readonly) map.set(key, JSON.stringify(chart));
  }

  form.onsubmit = event => {
    event.preventDefault();
    if (readonly) return;
    if (
      !chartRange(values.value).length ||
      (labels.value.trim() && !chartRange(labels.value).length)
    ) {
      status.textContent = `Choisis jusqu’à ${chartPointLimit} cellules sur une ligne ou une colonne, par exemple B2:B6.`;
      return;
    }
    store(
      {
        kind: 'range',
        options: {
          title: title.value,
          type: type.value as ChartType,
          labels: labels.value.trim(),
          values: values.value.trim(),
        },
      },
      editing
    );
    form.hidden = true;
    editing = undefined;
    status.textContent = '';
  };

  function importText(source: string) {
    const snapshot = parseChartFile(source.trim());
    if (!snapshot) {
      status.textContent = 'Fichier de graphique invalide.';
      return;
    }
    store({ kind: 'snapshot', snapshot });
    status.textContent = 'Graphique importé.';
  }

  if (!readonly) {
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.onchange = async () => {
      const selected = file.files?.[0];
      file.value = '';
      if (!selected) return;
      try {
        if (selected.size > 100_000) {
          status.textContent = 'Fichier de graphique trop volumineux.';
          return;
        }
        importText(await selected.text());
      } catch {
        status.textContent = 'Lecture du fichier impossible.';
      }
    };
    toolbar.append(
      button('Nouveau graphique', () => showForm()),
      button('Importer un graphique JSON', () => file.click()),
      file
    );
    content.append(toolbar, form);
  }
  content.append(status, list);

  function refresh() {
    const charts = chartsIn(map);
    summary.textContent =
      'Graphiques' + (charts.length ? ` (${charts.length})` : '');
    if (!charts.length) {
      list.replaceChildren();
      return;
    }
    const focused = document.activeElement;
    const active =
      focused instanceof HTMLElement && list.contains(focused)
        ? { key: focused.dataset.chartKey, action: focused.textContent }
        : undefined;
    list.replaceChildren(
      ...charts.map(({ key, chart }) => {
        const snapshot = chartSnapshot(chart, calculate);
        const svg = renderChart(snapshot);
        const card = document.createElement('figure');
        card.className = 'spreadsheet-chart';
        const actions = document.createElement('figcaption');
        actions.className = 'spreadsheet-chart-toolbar';
        const filename =
          snapshot.title
            .replace(/[^\p{L}\p{N}_ -]/gu, '')
            .trim()
            .slice(0, 60) || 'Graphique';
        const exportImage = async (insert = false) => {
          status.textContent = insert
            ? 'Insertion du graphique…'
            : 'Création du PNG…';
          try {
            const image = await chartPng(svg);
            if (insert && insertImage)
              await insertImage(image, snapshot.title || 'Graphique');
            else await downloadBlob(image, filename + '.png');
            status.textContent = '';
          } catch {
            status.textContent = insert
              ? 'Insertion du graphique impossible.'
              : 'Export PNG impossible.';
          }
        };
        const exportData = (blob: Blob, extension: string) => {
          downloadBlob(blob, filename + extension).catch(() => {
            status.textContent = 'Export du graphique impossible.';
          });
        };
        actions.append(
          button('PNG', () => void exportImage()),
          button('SVG', () => exportData(svgFile(svg), '.svg')),
          button('JSON', () =>
            exportData(
              new Blob([chartFile(snapshot)], { type: 'application/json' }),
              '.json'
            )
          )
        );
        if (!readonly && insertImage) {
          actions.append(
            button('Insérer dans les notes', () => void exportImage(true))
          );
        }
        if (!readonly && placeChart) {
          actions.append(
            button('Placer sur le canevas', () => placeChart(key))
          );
        }
        if (!readonly) {
          if (chart.kind === 'range') {
            actions.append(
              button('Modifier', () => showForm(key, chart.options))
            );
          }
          actions.append(
            button('Supprimer', () => {
              if (editing === key) form.hidden = true;
              const remove = () => {
                removeCanvasChart(map, key);
                map.delete(key);
              };
              if (map.doc) map.doc.transact(remove);
              else remove();
            })
          );
        }
        for (const action of actions.children) {
          if (action instanceof HTMLElement) action.dataset.chartKey = key;
        }
        card.append(svg, actions);
        return card;
      })
    );
    if (active) {
      const next = [...list.querySelectorAll<HTMLButtonElement>('button')].find(
        item =>
          item.dataset.chartKey === active.key &&
          item.textContent === active.action
      );
      next?.focus({ preventScroll: true });
    }
  }

  return { panel, refresh };
}
