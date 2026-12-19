import { I18n } from '@affine/i18n';
import type { Store } from '@blocksuite/affine/store';

import { createChartEditor } from '../../components/spreadsheet/chart-editor';
import { chartFieldGroup } from '../../components/spreadsheet/chart-fields';
import { setChartOptions } from '../../components/spreadsheet/chart-filters-form';
import {
  chartAggregations,
  chartNumber,
  type ChartType,
  supportsChartSeries,
} from '../../components/spreadsheet/chart-model';
import { chartSettingsForm } from '../../components/spreadsheet/chart-settings-form';
import { sourceSelector } from '../../components/spreadsheet/chart-source-form';
import {
  chartSource,
  chartSources,
  type TableChartOptions,
  tableChartSnapshot,
} from './table-source';

export function openTableChartDialog(
  store: Store,
  save: (options: TableChartOptions) => void,
  initial?: TableChartOptions,
  initialType?: ChartType,
  sourceId?: string,
  section?: 'filters',
  changeMode?: (mode: 'own' | 'sheet') => void
) {
  const dialog = createChartEditor(() =>
    tableChartSnapshot(store, readOptions())
  );
  const { title, type, data, style, field, status } = dialog;
  function select(
    text: string,
    items: [string, string][] = [],
    value?: string
  ) {
    const input = document.createElement('select');
    setChartOptions(input, items, value);
    const fieldParts = field(text, input);
    return { input, ...fieldParts };
  }

  title.value = initial?.title ?? '';
  if (changeMode) {
    const mode = sourceSelector('table', true);
    field(I18n['com.affine.spreadsheet.chart.source'](), mode);
    mode.onchange = () => {
      const selected = mode.value;
      if (selected !== 'own' && selected !== 'sheet') return;
      dialog.close();
      changeMode(selected);
    };
  }
  const sources = chartSources(store);
  const { input: source, label: sourceLabel } = select(
    I18n['com.affine.spreadsheet.source'](),
    sources.map(({ id, label }) => [id, label]),
    initial?.sourceId ?? sourceId
  );
  type.value = initialType ?? initial?.type ?? 'bar';
  const header = document.createElement('input');
  header.type = 'checkbox';
  header.checked = initial?.header ?? true;
  const headerField = field(
    I18n['com.affine.spreadsheet.chart.header'](),
    header
  );
  data.append(
    chartFieldGroup(
      I18n['com.affine.spreadsheet.chart.source'](),
      sourceLabel,
      headerField.label
    )
  );
  const categoryField = select(
    I18n['com.affine.spreadsheet.chart.categories']()
  );
  const { input: category } = categoryField;
  const measureField = select(I18n['com.affine.spreadsheet.chart.values']());
  const { input: measure } = measureField;
  const aggregationField = select(
    I18n['com.affine.spreadsheet.chart.aggregate'](),
    Object.entries(chartAggregations),
    initial?.aggregation
  );
  const { input: aggregation } = aggregationField;
  const seriesField = select(I18n['com.affine.spreadsheet.chart.group-by']());
  const { input: series } = seriesField;
  const x = chartFieldGroup(
    I18n['com.affine.spreadsheet.chart.x-axis'](),
    categoryField.label
  );
  const y = chartFieldGroup(
    I18n['com.affine.spreadsheet.chart.y-axis'](),
    measureField.label,
    aggregationField.label,
    seriesField.label
  );
  data.append(x, y);
  const settings = chartSettingsForm(type, aggregation, {
    preview: data =>
      tableChartSnapshot(store, { ...readOptions(), data }).points,
  });
  data.append(...settings.dataElements);
  style.append(...settings.styleElements);
  function readOptions(): TableChartOptions {
    return {
      sourceId: source.value,
      title: title.value.trim(),
      type: type.value as ChartType,
      category: category.value,
      measure: measure.value,
      series: series.value,
      aggregation: aggregation.value as TableChartOptions['aggregation'],
      header: header.checked,
      ...settings.read(),
    };
  }

  function showFields() {
    const scatter = type.value === 'scatter';
    const number = type.value === 'number';
    const circular = type.value === 'donut' || type.value === 'pie';
    categoryField.caption.textContent = scatter
      ? I18n['com.affine.spreadsheet.chart.x-values']()
      : I18n['com.affine.spreadsheet.chart.categories']();
    x.hidden = number;
    x.legend.textContent = circular
      ? I18n['com.affine.spreadsheet.chart.categories']()
      : I18n['com.affine.spreadsheet.chart.x-axis']();
    y.legend.textContent =
      number || circular
        ? I18n['com.affine.spreadsheet.chart.measure']()
        : I18n['com.affine.spreadsheet.chart.y-axis']();
    measureField.label.toggleAttribute(
      'hidden',
      !scatter && aggregation.value === 'count'
    );
    aggregationField.label.toggleAttribute('hidden', scatter);
    seriesField.label.toggleAttribute(
      'hidden',
      !supportsChartSeries(type.value as ChartType)
    );
    settings.update();
  }

  function setColumns(
    previousCategory?: string,
    previousMeasure?: string,
    previousSeries?: string
  ) {
    const data = chartSource(store, source.value, header.checked);
    headerField.label.toggleAttribute('hidden', !data?.table);
    const columns = data?.columns ?? [];
    const numeric =
      data &&
      columns.find(col =>
        data.rows.some(row => chartNumber(data.read(row, col.id)) !== undefined)
      );
    const entries = columns.map(({ id, label }): [string, string] => [
      id,
      label,
    ]);
    setChartOptions(
      category,
      [['', I18n['com.affine.spreadsheet.chart.per-row']()], ...entries],
      previousCategory ?? columns.find(col => col.id !== numeric?.id)?.id
    );
    setChartOptions(measure, entries, previousMeasure ?? numeric?.id);
    settings.setFields(entries);
    setChartOptions(
      series,
      [['', I18n['com.affine.spreadsheet.chart.no-series']()], ...entries],
      previousSeries
    );
    if (!initial && !numeric) aggregation.value = 'count';
    showFields();
  }

  source.onchange = () => setColumns();
  header.onchange = () =>
    setColumns(category.value, measure.value, series.value);
  category.onchange = measure.onchange = series.onchange = settings.update;
  type.onchange = aggregation.onchange = showFields;
  setColumns(initial?.category, initial?.measure, initial?.series);
  settings.set({
    data: initial?.data ?? { sort: initial?.sort },
    style: initial?.style,
  });
  if (!sources.length)
    status.textContent = I18n['com.affine.spreadsheet.chart.needs-table']();
  function submit() {
    const current = chartSource(store, source.value, header.checked);
    if (store.readonly || !current) {
      status.textContent =
        I18n['com.affine.spreadsheet.chart.missing-source']();
      return;
    }
    // Resolve the IDs again in case a collaborator changed the table while
    // this dialog was open. A title edit should never change the data source.
    const options = readOptions();
    const columns = new Set(current.columns.map(column => column.id));
    const selected = [
      options.category,
      options.measure,
      options.series,
      ...(options.data?.filters ?? []).map(filter => filter.field),
    ];
    if (selected.some(id => id && !columns.has(id))) {
      status.textContent =
        I18n['com.affine.spreadsheet.chart.source-changed']();
      return;
    }
    try {
      save(options);
      dialog.close();
    } catch {
      status.textContent = I18n['com.affine.spreadsheet.chart.save-error']();
    }
  }
  dialog.show({
    heading: initial
      ? I18n['com.affine.spreadsheet.chart.edit']()
      : I18n['com.affine.spreadsheet.chart.from-table'](),
    editing: Boolean(initial),
    disabled: !sources.length,
    focusFilters: section === 'filters' ? settings.showFilters : undefined,
    submit,
  });
}
