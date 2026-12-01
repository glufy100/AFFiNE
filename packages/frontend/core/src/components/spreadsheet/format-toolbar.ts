import { cellStyle, clearCellStyle, setCellStyle } from './format';
import type { SheetMap } from './model';

export function mountFormatToolbar(map: SheetMap, address: () => string) {
  const toolbar = document.createElement('div');
  toolbar.className = 'spreadsheet-format-toolbar';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Mise en forme de la cellule');
  const marks = [
    { style: 'bold', label: 'Gras', text: 'G' },
    { style: 'italic', label: 'Italique', text: 'I' },
    { style: 'underline', label: 'Souligné', text: 'S' },
  ] as const;
  const markButtons = marks.map(({ style, label, text }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'spreadsheet-action spreadsheet-format-' + style;
    button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.onclick = () => {
      const cell = address();
      setCellStyle(map, cell, style, cellStyle(map, cell, style) ? '' : '1');
    };
    toolbar.append(button);
    return { button, style };
  });

  const alignment = document.createElement('select');
  alignment.className = 'spreadsheet-action';
  alignment.setAttribute('aria-label', 'Alignement');
  for (const [value, label] of [
    ['', 'Alignement'],
    ['left', 'Gauche'],
    ['center', 'Centré'],
    ['right', 'Droite'],
  ]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    alignment.append(option);
  }
  alignment.onchange = () =>
    setCellStyle(map, address(), 'align', alignment.value);
  toolbar.append(alignment);

  const colors = [
    { style: 'color', label: 'Texte', fallback: '#202124' },
    { style: 'background', label: 'Fond', fallback: '#ffffff' },
  ] as const;
  const colorInputs = colors.map(({ style, label, fallback }) => {
    const group = document.createElement('label');
    group.className = 'spreadsheet-format-color';
    const input = document.createElement('input');
    input.type = 'color';
    input.setAttribute('aria-label', 'Couleur · ' + label);
    input.onchange = () => setCellStyle(map, address(), style, input.value);
    group.append(label, input);
    toolbar.append(group);
    return { input, style, fallback };
  });

  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'spreadsheet-action';
  clear.textContent = 'Effacer le style';
  clear.onclick = () => clearCellStyle(map, address());
  toolbar.append(clear);

  function refresh() {
    const cell = address();
    for (const { button, style } of markButtons) {
      button.setAttribute(
        'aria-pressed',
        String(!!cellStyle(map, cell, style))
      );
    }
    alignment.value = cellStyle(map, cell, 'align');
    for (const { input, style, fallback } of colorInputs) {
      input.value = cellStyle(map, cell, style) || fallback;
    }
  }

  return { toolbar, refresh };
}
