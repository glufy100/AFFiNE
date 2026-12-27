import { EdgelessCRUDIdentifier } from '@blocksuite/affine-block-surface';
import { ShapeElementModel } from '@blocksuite/affine-model';
import {
  EditPropsStore,
  placementLabel,
  preciseBounds,
  type ToolbarContext,
} from '@blocksuite/affine-shared/services';
import { Bound } from '@blocksuite/global/gfx';
import { RulerPanelIcon } from '@blocksuite/icons/lit';
import { html } from 'lit';

export function editableShape(ctx: ToolbarContext) {
  const models = ctx.getSurfaceModels();
  const model = models[0];
  if (
    !ctx.store.readonly &&
    models.length === 1 &&
    model instanceof ShapeElementModel &&
    !model.group &&
    !model.isLocked()
  )
    return model;
  return;
}

export function renderPositionMenu(ctx: ToolbarContext) {
  const model = editableShape(ctx);
  if (!model) return null;
  const props = ctx.std.get(EditPropsStore);
  const title = placementLabel(ctx.std, 'position');
  const fields = ['x', 'y', 'w', 'h', 'rotate'] as const;
  const value = (key: (typeof fields)[number]) =>
    String(Number(model[key].toFixed(4)));
  function refresh(menu: Element) {
    for (const key of fields) {
      const field = menu.querySelector<HTMLInputElement>(
        'input[name="' + key + '"]'
      );
      if (field) field.value = value(key);
    }
  }
  function change(input: HTMLInputElement, key: (typeof fields)[number]) {
    const target = editableShape(ctx);
    const menu = input.closest('editor-menu-button');
    if (!menu || !target || target !== model) return;
    const value = input.valueAsNumber;
    if (
      input.checkValidity() &&
      Number.isFinite(value) &&
      target[key] !== value
    ) {
      const bounds =
        key === 'rotate'
          ? undefined
          : preciseBounds(target, key, value, props.canvasGrid.lockRatio);
      const patch = bounds
        ? {
            xywh: new Bound(bounds.x, bounds.y, bounds.w, bounds.h).serialize(),
          }
        : key === 'rotate'
          ? { rotate: value }
          : null;
      if (patch) {
        ctx.store.captureSync();
        ctx.std.get(EdgelessCRUDIdentifier).updateElement(target.id, patch);
        ctx.store.captureSync();
      }
    }
    refresh(menu);
  }

  return html`
    <editor-menu-button
      .contentPadding=${'12px'}
      @toggle=${(e: CustomEvent<boolean>) => {
        if (e.detail) refresh(e.currentTarget as Element);
      }}
      .button=${html`<editor-icon-button aria-label=${title} .tooltip=${title}>${RulerPanelIcon()}</editor-icon-button>`}
    >
      <div
        class="custom"
        style="display:grid;gap:8px;min-width:210px;color:var(--affine-text-primary-color);font-size:14px"
        @click=${(e: Event) => e.stopPropagation()}
      >
        <strong>${title}</strong>
        ${fields.map(
          key => html` <label
            style="display:flex;align-items:center;justify-content:space-between;gap:12px"
          >
            ${key === 'x' || key === 'y' ? key.toUpperCase() : placementLabel(ctx.std, key === 'rotate' ? 'rotation' : key)}
            <input
              name=${key}
              type="number"
              required
              step="any"
              min=${key === 'rotate' ? -360 : key === 'w' || key === 'h' ? 1 : -1e6}
              max=${key === 'rotate' ? 360 : 1e6}
              style="width:100px;border:1px solid var(--affine-border-color);border-radius:6px;padding:4px 6px;background:var(--affine-background-primary-color);color:inherit;font:inherit"
              .value=${value(key)}
              @change=${(e: Event) => change(e.target as HTMLInputElement, key)}
              @keydown=${(e: KeyboardEvent) => {
                const input = e.target as HTMLInputElement;
                if (e.key === 'Escape') input.value = value(key);
                if (e.key === 'Enter') input.blur();
              }}
            />
          </label>`
        )}
        <label
          style="display:flex;align-items:center;justify-content:space-between"
        >
          ${placementLabel(ctx.std, 'lock')}
          <input
            type="checkbox"
            .checked=${props.canvasGrid.lockRatio}
            @change=${(e: Event) => props.updateCanvasGrid({ lockRatio: (e.target as HTMLInputElement).checked })}
          />
        </label>
      </div>
    </editor-menu-button>
  `;
}
