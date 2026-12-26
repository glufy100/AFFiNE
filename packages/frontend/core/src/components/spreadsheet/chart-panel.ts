import { I18n } from '@affine/i18n';
import { nanoid } from 'nanoid';

import { createChartEditor } from './chart-editor';
import { chartFieldGroup } from './chart-fields';
import { setChartOptions } from './chart-filters-form';
import {
  type ChartAggregation,
  chartAggregations,
  chartFileLimit,
  type ChartOptions,
  chartPointLimit,
  chartPrefix,
  chartRangeLength,
  chartsIn,
  chartSnapshot,
  type ChartType,
  parseChartFile,
  type SheetChart,
  suggestChartOptions,
  supportsChartSeries,
  validChartRanges,
} from './chart-model';
import {
  newOwnChart,
  type OwnChartOptions,
  ownChartSnapshot,
} from './chart-own-data';
import { chartSettingsForm } from './chart-settings-form';
import {
  chartSeriesForm,
  ownChartForm,
  sourceSelector,
} from './chart-source-form';
import { sheetButton } from './controls';
import { calculateSheet, type SheetMap } from './model';
import { editSheet } from './sheet-history';

export type InsertChartImage = (image: Blob, caption: string) => Promise<void>;

export type ChartPlacementActions = {
  placeChart?: (key: string) => void | Promise<void>;
  placeInNote?: (key: string) => void | Promise<void>;
  insertChartImage?: InsertChartImage;
  chartInDocument?: (key: string) => boolean;
};

type ChartDestination = {
  label: string;
  place: (key: string) => void | Promise<void>;
};

type NoteChartEditor = {
  mode: 'own' | 'sheet';
  own?: OwnChartOptions | null;
  linked: () => ChartOptions | undefined;
  alternateTable?: () => void;
  save: (
    source:
      | { mode: 'own'; options: OwnChartOptions }
      | { mode: 'sheet'; options: ChartOptions }
  ) => void;
};

export function mountChartDialog(
  map: SheetMap,
  destinations: ChartDestination[] = [],
  note?: NoteChartEditor
) {
  const panel = createChartEditor(() =>
    isOwn() ? ownChartSnapshot(readOwn()) : preview(readOptions())
  );
  const { title, type, field, data, style, status, library } = panel;
  const source =
    note && sourceSelector(note.mode, Boolean(note.alternateTable));
  const isOwn = () => source?.value === 'own';
  const ownForm = note && ownChartForm();
  const preview = (options: ChartOptions) =>
    chartSnapshot({ kind: 'range', options }, calculateSheet(map));
  let editing: string | undefined;
  let disposed = false;

  const labels = document.createElement('input');
  labels.maxLength = chartRangeLength;
  labels.placeholder = 'A2:A6';
  const labelsField = field(
    I18n['com.affine.spreadsheet.chart.labels'](),
    labels
  );
  const values = document.createElement('input');
  values.maxLength = chartRangeLength;
  values.required = true;
  values.placeholder = 'B2:B6';
  const valuesField = field(
    I18n['com.affine.spreadsheet.chart.values'](),
    values
  );
  const aggregation = document.createElement('select');
  setChartOptions(aggregation, Object.entries(chartAggregations));
  const aggregationField = field(
    I18n['com.affine.spreadsheet.chart.aggregate'](),
    aggregation
  );
  const series = document.createElement('input');
  series.maxLength = chartRangeLength;
  series.placeholder = 'C2:C6';
  const seriesField = field(
    I18n['com.affine.spreadsheet.chart.group-by'](),
    series
  );
  const firstName = document.createElement('input');
  firstName.maxLength = 100;
  firstName.placeholder = I18n['com.affine.spreadsheet.optional']();
  const firstNameField = field(
    I18n['com.affine.spreadsheet.chart.series-name'](),
    firstName
  );
  const named = chartSeriesForm(
    () => ({ name: firstName.value.trim(), y: values.value.trim() }),
    showAxes
  );
  const x = chartFieldGroup(
    I18n['com.affine.spreadsheet.chart.x-axis'](),
    labelsField.label
  );
  const y = chartFieldGroup(
    I18n['com.affine.spreadsheet.chart.y-axis'](),
    firstNameField.label,
    valuesField.label,
    aggregationField.label,
    seriesField.label
  );
  data.append(x, y, named.node);
  // Load ranges on the first switch to the sheet. Loading them on every
  // switch would overwrite unsaved changes in this dialog.
  let linkedLoaded = false;
  let sourceDocId: string | undefined;
  function setRanges(options?: ChartOptions) {
    sourceDocId = options?.sourceDocId;
    aggregation.value = options?.aggregation ?? 'sum';
    labels.value = options?.labels ?? 'A2:A6';
    values.value = options?.values ?? 'B2:B6';
    series.value = options?.series ?? '';
    firstName.value = '';
    named.set(
      options?.rangeSeries ??
        (note && !options ? [{ name: '', y: values.value }] : [])
    );
    linkedLoaded = true;
  }
  if (source && ownForm) {
    data.prepend(
      field(I18n['com.affine.spreadsheet.chart.source'](), source).label
    );
    data.append(ownForm.node);
    source.onchange = () => {
      if (source.value === 'table' && note?.alternateTable) {
        panel.close();
        note.alternateTable();
        return;
      }
      if (!isOwn() && !linkedLoaded) {
        const options = note?.linked();
        setRanges(options);
        settings.set({ data: options?.data, style: settings.read().style });
      }
      status.textContent = '';
      showAxes();
    };
  }
  function showAxes() {
    const xy = type.value === 'scatter';
    const number = type.value === 'number';
    const circular = type.value === 'pie' || type.value === 'donut';
    const own = isOwn();
    const namedSeries = named.hasSeries();
    if (ownForm) {
      ownForm.node.hidden = !own;
      ownForm.showXY(xy);
    }
    x.hidden = own || number;
    y.hidden = own || (namedSeries && xy);
    values.required = !own && !namedSeries;
    firstNameField.label.toggleAttribute(
      'hidden',
      namedSeries || number || circular || Boolean(series.value.trim())
    );
    valuesField.label.toggleAttribute('hidden', namedSeries);
    named.node.hidden = own || (!namedSeries && number);
    named.showXY(xy);
    x.legend.textContent = circular
      ? I18n['com.affine.spreadsheet.chart.categories']()
      : I18n['com.affine.spreadsheet.chart.x-axis']();
    y.legend.textContent =
      number || circular
        ? I18n['com.affine.spreadsheet.chart.measure']()
        : I18n['com.affine.spreadsheet.chart.y-axis']();
    aggregationField.label.toggleAttribute('hidden', xy);
    seriesField.label.toggleAttribute(
      'hidden',
      namedSeries ||
        Boolean(firstName.value.trim()) ||
        !supportsChartSeries(type.value as ChartType)
    );
    settings.update();
    labelsField.caption.textContent = namedSeries
      ? xy
        ? I18n['com.affine.spreadsheet.chart.common-x']()
        : I18n['com.affine.spreadsheet.chart.optional-x']()
      : xy
        ? I18n['com.affine.spreadsheet.chart.optional-x-values']()
        : I18n['com.affine.spreadsheet.chart.optional-labels']();
  }
  type.onchange = aggregation.onchange = showAxes;
  for (const input of [labels, values, series]) {
    input.autocomplete = 'off';
    input.autocapitalize = 'characters';
    input.spellcheck = false;
  }
  const destination = document.createElement('select');
  if (destinations.length > 1) {
    destinations.forEach(({ label }, index) => {
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = label;
      destination.append(option);
    });
    data.prepend(
      field(I18n['com.affine.spreadsheet.chart.insert-into'](), destination)
        .label
    );
  }
  const settings = chartSettingsForm(type, aggregation, {
    sheet: true,
    isOwn,
    preview: data =>
      isOwn() ? [] : preview({ ...readOptions(), data }).points,
  });
  data.append(...settings.dataElements);
  style.append(...settings.styleElements);
  labels.onchange = values.onchange = settings.update;
  series.oninput = firstName.oninput = showAxes;
  function readOptions(): ChartOptions {
    const kind = type.value as ChartType;
    const name = firstName.value.trim();
    const rangeSeries =
      named.read() ??
      (name && (supportsChartSeries(kind) || kind === 'scatter')
        ? [{ name, y: values.value.trim() }]
        : undefined);
    return {
      title: title.value,
      type: kind,
      ...(sourceDocId ? { sourceDocId } : {}),
      labels: kind === 'number' ? '' : labels.value.trim(),
      values: rangeSeries?.[0].y ?? values.value.trim(),
      aggregation: aggregation.value as ChartAggregation,
      series:
        !rangeSeries && supportsChartSeries(kind) ? series.value.trim() : '',
      rangeSeries,
      ...settings.read(),
    };
  }
  function readOwn(): OwnChartOptions {
    return {
      title: title.value,
      type: type.value as ChartType,
      rows: ownForm?.read() ?? [],
      style: settings.read().style,
    };
  }
  function saveNote(source: Parameters<NoteChartEditor['save']>[0]) {
    try {
      note?.save(source);
      panel.close();
    } catch {
      status.textContent = I18n['com.affine.spreadsheet.chart.save-error']();
    }
  }

  async function place(key: string, created = false) {
    if (panel.busy || disposed) return;
    panel.busy = true;
    try {
      status.textContent = '';
      await destinations[Math.max(0, destination.selectedIndex)]?.place(key);
      if (panel.open) panel.close();
    } catch {
      if (created) map.delete(key);
      status.textContent = I18n['com.affine.spreadsheet.chart.insert-error']();
    } finally {
      panel.busy = false;
    }
  }

  async function store(chart: SheetChart) {
    if (panel.busy || disposed) return;
    if (editing && !map.has(editing)) {
      status.textContent = I18n['com.affine.spreadsheet.chart.unavailable']();
      return;
    }
    const key = editing ?? chartPrefix + nanoid();
    editSheet(map, () => map.set(key, JSON.stringify(chart)));
    if (editing) panel.close();
    else await place(key, true);
  }

  async function submit() {
    if (note && isOwn()) {
      saveNote({ mode: 'own', options: readOwn() });
      return;
    }
    const options = readOptions();
    const ranges = options.rangeSeries;
    const names = ranges?.map(
      ({ name }, index) =>
        name ||
        I18n['com.affine.spreadsheet.chart.numbered-series']({
          index: String(index + 1),
        })
    );
    if (names && new Set(names).size !== names.length) {
      status.textContent = I18n['com.affine.spreadsheet.chart.unique-name']();
      return;
    }
    if (!validChartRanges(options)) {
      status.textContent = I18n['com.affine.spreadsheet.chart.range-error']({
        limit: String(chartPointLimit),
      });
      return;
    }
    if (note) {
      saveNote({ mode: 'sheet', options });
      return;
    }
    await store({ kind: 'range', options });
  }

  const reuse = document.createElement('select');
  const reuseLabel = document.createElement('label');
  const placeExisting = sheetButton(
    I18n['com.affine.spreadsheet.chart.place'](),
    async () => {
      if (map.has(reuse.value)) await place(reuse.value);
    }
  );
  if (destinations.length) {
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.onchange = async () => {
      const selected = file.files?.[0];
      file.value = '';
      if (!selected) return;
      try {
        const snapshot =
          selected.size <= chartFileLimit &&
          parseChartFile((await selected.text()).trim());
        if (!panel.open || disposed) return;
        if (!snapshot) {
          status.textContent =
            I18n['com.affine.spreadsheet.chart.invalid-file']();
          return;
        }
        await store({ kind: 'snapshot', snapshot });
      } catch {
        status.textContent = I18n['com.affine.spreadsheet.chart.read-error']();
      }
    };
    reuseLabel.append(I18n['com.affine.spreadsheet.chart.existing'](), reuse);
    library.append(
      sheetButton(I18n['com.affine.spreadsheet.chart.import-json'](), () =>
        file.click()
      ),
      reuseLabel,
      placeExisting,
      file
    );
  }

  return {
    show(
      key?: string,
      options?: ChartOptions,
      initialType?: ChartType,
      section?: 'filters' | 'library'
    ) {
      if (panel.open || panel.busy || disposed) return;
      editing = key;
      linkedLoaded = false;
      if (!isOwn()) {
        options ??=
          note?.linked() ??
          (key || note ? undefined : suggestChartOptions(map));
        setRanges(options);
      }
      const appearance =
        note?.mode === 'own' ? (note.own ?? options) : (options ?? note?.own);
      title.value = appearance?.title ?? '';
      type.value = initialType ?? appearance?.type ?? 'bar';
      ownForm?.set(note?.own?.rows ?? newOwnChart().rows);
      settings.set({ data: options?.data, style: appearance?.style });
      showAxes();
      status.textContent = '';
      if (destinations.length) {
        destination.selectedIndex = 0;
        reuse.replaceChildren(
          ...chartsIn(map).map(({ key, chart }) => {
            const option = document.createElement('option');
            option.value = key;
            option.textContent =
              (chart.kind === 'range'
                ? chart.options.title
                : chart.snapshot.title) ||
              I18n['com.affine.spreadsheet.chart.name']();
            return option;
          })
        );
        reuse.selectedIndex = 0;
        reuseLabel.hidden = placeExisting.hidden = !reuse.length;
      }
      if (section === 'library') {
        const target = destination.closest('label');
        if (target) library.prepend(target);
        panel.show({
          heading: I18n['com.affine.spreadsheet.library'](),
          editing: false,
          libraryOnly: true,
          submit: () => {},
        });
        return;
      }
      const isEditing = Boolean(key || note);
      panel.show({
        heading: isEditing
          ? I18n['com.affine.spreadsheet.chart.edit']()
          : I18n['com.affine.spreadsheet.chart.insert'](),
        editing: isEditing,
        focusFilters: section === 'filters' ? settings.showFilters : undefined,
        submit,
      });
    },
    dispose() {
      disposed = true;
      panel.close();
    },
  };
}
