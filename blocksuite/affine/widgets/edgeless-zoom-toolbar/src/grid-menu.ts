import {
  type CanvasGrid,
  EditPropsStore,
  placementLabel,
} from '@blocksuite/affine-shared/services';
import { GridIcon } from '@blocksuite/icons/lit';
import type { BlockStdScope } from '@blocksuite/std';
import { html } from 'lit';

export function renderGridMenu(std: BlockStdScope) {
  const props = std.get(EditPropsStore);
  const settings = props.canvasGrid;
  const label = placementLabel(std, 'grid');
  const toggle = (key: 'grid' | 'objects' | 'guides') => html`
    <label>
      ${placementLabel(std, key === 'grid' ? 'snapGrid' : key)}
      <input
        type="checkbox"
        .checked=${settings[key]}
        @change=${(e: Event) => props.updateCanvasGrid({ [key]: (e.target as HTMLInputElement).checked })}
      />
    </label>
  `;
  const field = (key: 'step' | 'guideX' | 'guideY') => {
    const spacing = key === 'step';
    return html` <label
      >${placementLabel(std, key)}
      <input
        type="number"
        step=${spacing ? '1' : 'any'}
        min=${spacing ? 4 : -1e6}
        max=${spacing ? 256 : 1e6}
        ?required=${spacing}
        placeholder="—"
        .value=${String(settings[key] ?? '')}
        @change=${(event: Event) => {
          const input = event.target as HTMLInputElement;
          if (!input.checkValidity()) {
            input.value = String(settings[key] ?? '');
            return;
          }
          props.updateCanvasGrid({
            [key]: input.value ? input.valueAsNumber : undefined,
            ...(spacing && settings.style === 'auto'
              ? { style: 'dots' as const }
              : {}),
          });
        }}
      />
    </label>`;
  };
  return html`
    <editor-menu-button
      style="pointer-events:auto"
      .contentPadding=${'12px'}
      .button=${html`<editor-icon-button
        aria-label=${label}
        .tooltip=${label}
        .active=${settings.grid || settings.style === 'lines' || settings.style === 'dots'}
        >${GridIcon()}</editor-icon-button
      >`}
    >
      <div
        class="custom grid-options"
        @click=${(e: Event) => e.stopPropagation()}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement)
            e.target.blur();
        }}
      >
        <strong>${label}</strong>
        <label
          >${placementLabel(std, 'style')}
          <select
            @change=${(e: Event) => props.updateCanvasGrid({ style: (e.target as HTMLSelectElement).value as CanvasGrid['style'] })}
          >
            ${(['auto', 'none', 'dots', 'lines'] as const).map(style => html`<option value=${style} ?selected=${style === settings.style}>${placementLabel(std, style)}</option>`)}
          </select>
        </label>
        ${field('step')} ${toggle('grid')} ${toggle('objects')}
        ${toggle('guides')}
        ${settings.guides ? html`${field('guideX')}${field('guideY')}` : null}
      </div>
    </editor-menu-button>
  `;
}
