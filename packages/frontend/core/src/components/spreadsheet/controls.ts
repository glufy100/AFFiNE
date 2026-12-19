import { render, type TemplateResult } from 'lit';

export function sheetButton(
  text: string,
  action?: () => void | Promise<void>,
  className = 'spreadsheet-action'
) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.contentEditable = 'false';
  button.textContent = text;
  if (action) button.onclick = action;
  return button;
}

export function sheetIconButton(
  label: string,
  icon: TemplateResult,
  className?: string
) {
  const button = sheetButton('', undefined, className);
  button.title = label;
  button.setAttribute('aria-label', label);
  render(icon, button);
  return button;
}
