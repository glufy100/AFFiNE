import {
  ColumnBlockModel,
  type ColumnsBlockModel,
} from '@blocksuite/affine-model';
import { focusTextModel } from '@blocksuite/affine-rich-text';
import { BlockComponent } from '@blocksuite/std';
import { css, html, nothing } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';

function tracks(weights: number[]) {
  return weights.map(w => `minmax(0, ${w}fr)`).join(' ');
}

function weight(model: ColumnBlockModel) {
  const value = model.props.weight$.value;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export class ColumnsBlockComponent extends BlockComponent<ColumnsBlockModel> {
  static override styles = css`
    affine-columns {
      display: block;
      container: columns / inline-size;
      margin-block: 12px;
    }
    .affine-columns-grid {
      display: grid;
      gap: 24px;
      position: relative;
    }
    affine-column {
      min-width: 0;
      position: relative;
      display: block;
      overflow-wrap: anywhere;
    }
    .affine-column-tools {
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 4px;
      transition: opacity 0.12s;
    }
    :is(.affine-column-tools > button, affine-column > button.column-resize) {
      background: transparent;
      color: var(--affine-text-secondary-color);
      font: inherit;
      font-size: 13px;
      cursor: pointer;
      border: none;
      padding: 2px 6px;
      line-height: 18px;
      border-radius: 4px;
    }
    :is(
      .affine-column-tools > button,
      affine-column > button.column-resize
    ):hover,
    :is(
      .affine-column-tools > button,
      affine-column > button.column-resize
    ):focus-visible {
      background: var(--affine-hover-color);
      color: var(--affine-text-primary-color);
    }
    .affine-column-tools .column-grip {
      touch-action: none;
      cursor: grab;
      letter-spacing: 1px;
    }
    affine-column[data-drop] {
      border-radius: 6px;
      background: var(--affine-hover-color);
      outline: 1px solid var(--affine-primary-color);
    }
    .affine-columns-grid .column-resize {
      cursor: col-resize;
      touch-action: none;
      position: absolute;
      left: -18px;
      top: 0;
      width: 12px;
      bottom: 0;
      z-index: 1;
    }
    .column-resize::before {
      content: '';
      position: absolute;
      inset: 3px 5px;
      background: var(--affine-border-color);
      border-radius: 2px;
    }
    .column-resize:is(:hover, :focus-visible, :active)::before {
      background: var(--affine-primary-color);
    }
    @media (hover: hover) {
      .affine-columns-grid:not(:hover, :focus-within) .affine-column-tools {
        opacity: 0.35;
      }
    }
    @container columns (max-width: 480px) {
      .affine-columns-grid {
        display: block;
      }
      .column-resize {
        display: none;
      }
      affine-column + affine-column {
        border-top: 1px solid var(--affine-border-color);
      }
    }
    @media print {
      .affine-column-tools,
      .column-resize {
        display: none;
      }
    }
  `;

  get columns() {
    return this.model.children.filter(
      (model): model is ColumnBlockModel => model instanceof ColumnBlockModel
    );
  }

  ungroup() {
    const note = this.model.parent;
    if (this.store.readonly || !note) return;
    const blocks = this.columns.flatMap(column => column.children);
    // Never delete the containers if a client-specific block cannot be moved out.
    if (!blocks.every(b => this.store.schema.isValid(b.flavour, note.flavour)))
      return;
    this.store.captureSync();
    if (blocks.length) this.store.moveBlocks(blocks, note, this.model);
    // Wait for the move transaction to update the models. If a move was
    // rejected, keep the row and its remaining contents intact.
    if (this.columns.some(column => column.children.length)) return;
    this.store.deleteBlock(this.model);
    this.store.captureSync();
    const first = blocks[0];
    if (first?.text) focusTextModel(this.std, first.id);
  }

  override renderBlock() {
    return html`<div
      class="affine-block-children-container affine-columns-grid"
      style=${styleMap({ gridTemplateColumns: tracks(this.columns.map(weight)) })}
    >
      ${this.renderChildren(this.model)}
    </div>`;
  }
}

// Track a single pointer, including drags outside the separator. Only commit
// changes at pointer-up so one undo restores the entire adjustment.
function trackPointer(
  event: PointerEvent,
  move: (event: PointerEvent) => void,
  finish: (commit: boolean) => void
) {
  if (event.button !== 0 || !event.isPrimary) return;
  event.preventDefault();
  event.stopPropagation();
  const button = event.currentTarget as HTMLElement;
  const controller = new AbortController();
  const { signal } = controller;
  button.setPointerCapture(event.pointerId);
  button.addEventListener(
    'pointermove',
    e => {
      if (e.pointerId === event.pointerId) move(e);
    },
    { signal }
  );
  const end = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    controller.abort();
    finish(e.type === 'pointerup' && button.isConnected);
  };
  button.addEventListener('pointerup', end, { signal });
  button.addEventListener('pointercancel', end, { signal });
  button.addEventListener('lostpointercapture', end, { signal });
}

export class ColumnBlockComponent extends BlockComponent<ColumnBlockModel> {
  private get row() {
    const parent = this.parentComponent;
    return parent instanceof ColumnsBlockComponent ? parent : null;
  }

  private addLine() {
    if (this.store.readonly) return;
    this.store.captureSync();
    const id = this.store.addBlock('affine:paragraph', {}, this.model);
    focusTextModel(this.std, id);
  }

  private move(target: ColumnBlockModel | undefined) {
    const row = this.row;
    if (!row || !target || this.store.readonly || target === this.model) return;
    const from = row.columns.indexOf(this.model);
    const to = row.columns.indexOf(target);
    if (from < 0 || to < 0) return;
    this.store.captureSync();
    this.store.moveBlocks([this.model], row.model, target, to < from);
    this.store.captureSync();
  }

  private drag(event: PointerEvent) {
    const row = this.row;
    if (!row || this.store.readonly) return;
    let target: ColumnBlockComponent | undefined;
    trackPointer(
      event,
      e => {
        if (target) delete target.dataset.drop;
        target = row.childBlocks.find((b): b is ColumnBlockComponent => {
          if (!(b instanceof ColumnBlockComponent) || b === this) return false;
          const rect = b.getBoundingClientRect();
          return (
            e.clientX >= rect.left &&
            e.clientX <= rect.right &&
            e.clientY >= rect.top &&
            e.clientY <= rect.bottom
          );
        });
        if (target) target.dataset.drop = '';
      },
      commit => {
        if (target) delete target.dataset.drop;
        if (commit && target?.isConnected) this.move(target.model);
      }
    );
  }

  private resize(event: PointerEvent | KeyboardEvent) {
    const row = this.row;
    const grid = this.parentElement;
    if (!row || !grid || this.store.readonly) return;
    const columns = row.columns;
    const index = columns.indexOf(this.model);
    const prev = columns[index - 1];
    if (!prev) return;
    const left = this.std.view.getBlock(prev.id);
    if (!left) return;
    const leftWidth = left.getBoundingClientRect().width;
    const width = leftWidth + this.getBoundingClientRect().width;
    if (width <= 0) return;
    const weights = columns.map(weight);
    const sum = weights[index - 1] + weights[index];
    const adjust = (dx: number) => {
      const min = Math.min(0.4, 90 / width);
      const ratio = Math.max(min, Math.min(1 - min, (leftWidth + dx) / width));
      weights[index - 1] = sum * ratio;
      weights[index] = sum - weights[index - 1];
    };
    const finish = (commit: boolean) => {
      grid.style.gridTemplateColumns = tracks(row.columns.map(weight));
      if (
        !commit ||
        this.store.readonly ||
        this.row !== row ||
        row.columns[index - 1] !== prev ||
        row.columns[index] !== this.model
      )
        return;
      this.store.captureSync();
      this.store.transact(() => {
        this.store.updateBlock(prev, { weight: weights[index - 1] });
        this.store.updateBlock(this.model, { weight: weights[index] });
      });
      this.store.captureSync();
    };
    if (event instanceof KeyboardEvent) {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.stopPropagation();
      event.preventDefault();
      adjust(event.key === 'ArrowLeft' ? -16 : 16);
      finish(true);
      return;
    }
    trackPointer(
      event,
      e => {
        adjust(e.clientX - event.clientX);
        grid.style.gridTemplateColumns = tracks(weights);
      },
      finish
    );
  }

  private onMoveKey(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const row = this.row;
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    const index = row.columns.indexOf(this.model);
    this.move(row.columns[index + (event.key === 'ArrowLeft' ? -1 : 1)]);
  }

  override renderBlock() {
    const row = this.row;
    const index = row?.columns.indexOf(this.model) ?? -1;
    const editable = !this.store.readonly$.value;
    return html`
      ${
        editable
          ? html`
              <div class="affine-column-tools" contenteditable="false">
                <button
                  type="button"
                  class="column-grip"
                  title="Drag or use the arrow keys to move this column"
                  aria-label="Move column ${index + 1}"
                  @pointerdown=${this.drag}
                  @keydown=${this.onMoveKey}
                >
                  ⠿
                </button>
                <button
                  type="button"
                  aria-label="Add paragraph"
                  title="Add paragraph"
                  @click=${this.addLine}
                >
                  +
                </button>
                ${
                  index === 0
                    ? html`
                        <button
                          type="button"
                          aria-label="Stack columns"
                          title="Stack columns without losing content"
                          @click=${() => row?.ungroup()}
                        >
                          ☰
                        </button>
                      `
                    : nothing
                }
              </div>
              ${
                index > 0
                  ? html`
                      <button
                        type="button"
                        class="column-resize"
                        contenteditable="false"
                        aria-label="Resize columns ${index} and ${index + 1}"
                        title="Drag or use the arrow keys to resize"
                        @keydown=${this.resize}
                        @pointerdown=${this.resize}
                      ></button>
                    `
                  : nothing
              }
            `
          : nothing
      }
      <div class="affine-block-children-container">
        ${this.renderChildren(this.model)}
      </div>
    `;
  }
}
