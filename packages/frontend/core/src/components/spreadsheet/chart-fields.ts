import { I18n } from '@affine/i18n';

import { chartTypes } from './chart-model';

export function chartTypePicker(select: HTMLSelectElement) {
  const group = document.createElement('fieldset');
  group.className = 'spreadsheet-chart-type';
  const title = document.createElement('legend');
  title.textContent = I18n['com.affine.spreadsheet.chart.type']();
  select.hidden = true;
  select.setAttribute('aria-label', title.textContent);
  const tiles = document.createElement('div');
  for (const [value, name] of Object.entries(chartTypes)) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.textContent = name;
    tile.dataset.type = value;
    tile.onclick = () => {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    };
    tiles.append(tile);
  }
  group.append(title, select, tiles);
  return {
    group,
    update() {
      for (const tile of tiles.children)
        if (tile instanceof HTMLElement)
          tile.setAttribute(
            'aria-pressed',
            String(tile.dataset.type === select.value)
          );
    },
  };
}

export function chartFieldGroup(title: string, ...fields: HTMLElement[]) {
  const group = document.createElement('fieldset');
  group.className = 'spreadsheet-chart-field-group';
  const legend = document.createElement('legend');
  legend.textContent = title;
  group.append(legend, ...fields);
  return Object.assign(group, { legend });
}
