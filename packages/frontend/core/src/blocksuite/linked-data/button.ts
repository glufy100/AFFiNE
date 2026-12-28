import { getOrCreateI18n } from '@affine/i18n';
import { watch } from '@blocksuite/affine/global/lit';
import { RefNodeSlotsProvider } from '@blocksuite/affine/inlines/reference';
import { BlockComponent } from '@blocksuite/affine/std';
import { PlayIcon, SettingsIcon } from '@blocksuite/icons/lit';
import { RANGE_SYNC_EXCLUDE_ATTR } from '@blocksuite/std/inline';
import { css, html, nothing } from 'lit';

import {
  type Action,
  type ButtonConfig,
  buttonSchema,
  resolveActions,
} from './actions';
import { linkedConfig } from './block';
import { editor } from './button-editor';
import {
  authorizeButtonActions,
  hasLiveButtonPermissions,
} from './button-permissions';
import { databases, describe, runActions } from './button-runner';
import { label } from './labels';
import type { ButtonModel } from './model';
import { installWidgetSelection } from './selection';
import { styles } from './styles';

// Darker fills keep the white label legible on each button color.
const colors: Record<ButtonConfig['color'], string> = {
  blue: '#1c66b2',
  teal: '#047465',
  purple: '#7250aa',
  orange: '#aa520e',
};
const stop = (event: Event) => event.stopPropagation();
type Review = {
  actions: Action[];
  details: string[];
  original: string;
};
type Message =
  | 'invalidAction'
  | 'denied'
  | 'changed'
  | 'failedAction'
  | 'finished';

export class ActionButtonBlock extends BlockComponent<ButtonModel> {
  static override styles = [
    styles,
    css`
      .ab-line {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .ab-line button {
        border: 0;
        cursor: pointer;
        display: inline-flex;
        gap: 6px;
        align-items: center;
        border-radius: 7px;
        background: transparent;
        color: inherit;
        padding: 6px 9px;
        font: inherit;
        overflow-wrap: anywhere;
        max-width: 100%;
      }
      .ab-line button:hover {
        background: var(--affine-hover-color);
      }
      .ab-line svg {
        width: 17px;
        height: 17px;
        flex-shrink: 0;
      }
      .ab-line .ab-main,
      .ld-tools .ab-main {
        background: var(--ab-tint, var(--affine-primary-color));
        color: white;
        font-weight: 600;
      }
      .ab-line .ab-main:hover,
      .ld-tools .ab-main:hover {
        background: var(--ab-tint, var(--affine-primary-color));
        filter: brightness(0.93);
      }
      affine-action-button button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .ab-step {
        padding: 4px 0 8px;
        border-block-start: 1px solid var(--affine-border-color);
      }
      .ab-fields {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        padding: 8px 12px;
      }
      .ab-fields label {
        display: grid;
        min-width: 0;
        gap: 3px;
        flex: 1 1 152px;
        font-size: 13px;
        color: var(--affine-text-secondary-color);
      }
      .ab-fields label:has(textarea) {
        flex-basis: 100%;
      }
      .ab-fields :is(input, textarea, select) {
        border-color: var(--affine-border-color);
        background: var(--affine-background-primary-color);
        color: var(--affine-text-primary-color);
        width: 100%;
      }
      .ab-fields textarea {
        resize: vertical;
      }
      .ab-step strong select {
        max-width: min(64cqw, 285px);
      }
      .ab-confirm li {
        margin: 8px 10px 8px 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      affine-action-button [role='alert'] {
        color: var(--affine-error-color, #c53f39);
        margin: 5px 10px;
      }
    `,
  ];
  private draft?: ButtonConfig;
  private original = '';
  private review?: Review;
  private running = false;
  private message?: Message;
  private pages: { id: string; title: string }[] = [];

  override connectedCallback() {
    super.connectedCallback();
    this.setAttribute(RANGE_SYNC_EXCLUDE_ATTR, 'true');
    this.contentEditable = 'false';
    installWidgetSelection(this);
    const i18n = getOrCreateI18n();
    const refresh = () => this.requestUpdate();
    i18n.on('languageChanged', refresh);
    this.disposables.add(() => i18n.off('languageChanged', refresh));
    if (!this.model.props.config && this.editable()) this.edit();
  }

  private editable() {
    return (
      this.isConnected &&
      !this.store.readonly &&
      !!this.std.getOptional(linkedConfig.identifier) &&
      this.store.getModelById(this.model.id) === this.model
    );
  }
  private clear() {
    this.message = undefined;
    this.pages = [];
    this.review = undefined;
    this.draft = undefined;
    this.requestUpdate();
  }
  private edit() {
    if (!this.editable() || this.running) return;
    this.clear();
    this.original = JSON.stringify(this.model.props.config);
    this.draft = buttonSchema.safeParse(this.model.props.config).data ?? {
      name: '',
      color: 'blue',
      actions: [],
    };
  }

  private save() {
    if (!this.editable()) return;
    if (this.original !== JSON.stringify(this.model.props.config))
      return this.report('changed');
    try {
      const config = buttonSchema.parse(this.draft);
      describe(config.actions, databases(this.store));
      this.store.captureSync();
      this.store.updateBlock(this.model, { config });
      this.store.captureSync();
      this.clear();
    } catch {
      this.report('invalidAction');
    }
  }
  private report(message: Message) {
    this.message = message;
    this.requestUpdate();
  }
  private preview() {
    const services = this.std.getOptional(linkedConfig.identifier);
    if (!services || !this.editable() || this.running) return;
    this.clear();
    const now = new Date();
    const variables = {
      date: now.toLocaleDateString(),
      time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      page:
        services.docs.list.doc$(this.store.id).value?.title$.value ||
        label('empty'),
    };
    try {
      const config = buttonSchema.parse(this.model.props.config);
      const actions = resolveActions(config, variables);
      this.review = {
        original: JSON.stringify(config),
        actions,
        details: describe(actions, databases(this.store)),
      };
    } catch {
      this.report('invalidAction');
    }
  }
  private async confirm() {
    const review = this.review;
    const services = this.std.getOptional(linkedConfig.identifier);
    if (!services || !review || this.running || !this.editable()) return;
    this.running = true;
    this.requestUpdate();
    let started = false;
    try {
      const { docs } = services;
      if (
        !(await authorizeButtonActions(services, this.store.id, review.actions))
      )
        return this.report('denied');
      // Permissions can resolve after the note was closed or the button edited.
      // Recheck the live targets and execute only the previously displayed values.
      if (!this.editable() || this.review !== review) return;
      const config = buttonSchema.parse(this.model.props.config);
      const sources = databases(this.store);
      const details = describe(review.actions, sources);
      if (
        JSON.stringify(config) !== review.original ||
        details.some((value, i) => value !== review.details[i])
      )
        return this.report('changed');
      if (
        !hasLiveButtonPermissions(
          services,
          this.store.id,
          review.actions.some(a => a.kind === 'pageAction')
        )
      )
        return this.report('denied');
      started = true;
      this.pages = runActions(this.model, docs, review.actions, sources);
      this.report('finished');
    } catch {
      this.report(started ? 'failedAction' : 'changed');
    } finally {
      this.review = undefined;
      this.running = false;
      this.requestUpdate();
    }
  }

  override renderBlock() {
    const config = buttonSchema.safeParse(this.model.props.config).data;
    const readonly =
      this.store.readonly$.value ||
      !this.std.getOptional(linkedConfig.identifier);
    const draft = !readonly && this.draft;
    const review = !readonly && this.review;
    const title = config?.name || label('actionButton');
    return html`<section
        contenteditable="false"
        @keydown=${stop}
        @copy=${stop}
        @paste=${stop}
        @cut=${stop}
        style=${'--ab-tint:' + colors[config?.color ?? 'blue']}
      >
        ${
          draft
            ? html`<div class="ld-panel">
                <header class="ld-tools">
                  <strong>${label('editButton')}</strong>
                  <button
                    type="button"
                    @click=${() => {
                      if (this.editable()) {
                        this.store.captureSync();
                        this.store.deleteBlock(this.model);
                      }
                    }}
                  >
                    ${label('deleteButton')}
                  </button>
                </header>
                ${editor(draft, databases(this.store), next => {
                  this.draft = next;
                  this.message = undefined;
                  this.requestUpdate();
                })}
                <div class="ld-tools">
                  <button class="ab-main" type="button" @click=${this.save}>
                    ${label('saveButton')}
                  </button>
                  <button type="button" @click=${this.clear}>
                    ${label('cancel')}
                  </button>
                </div>
              </div>`
            : review
              ? html`<div class="ld-panel ab-confirm">
                  <header class="ld-tools">
                    <strong>${label('previewActions')} · ${title}</strong>
                  </header>
                  <ol>
                    ${review.actions.map((a, i) => html`<li><strong>${label(a.kind)}</strong><br />${review.details[i]}</li>`)}
                  </ol>
                  <div class="ld-tools">
                    <button
                      type="button"
                      class="ab-main"
                      ?disabled=${this.running}
                      @click=${this.confirm}
                    >
                      ${label('confirmRun')}
                    </button>
                    <button
                      type="button"
                      ?disabled=${this.running}
                      @click=${this.clear}
                    >
                      ${label('cancel')}
                    </button>
                  </div>
                </div>`
              : html`<div class="ab-line">
                  <button
                    type="button"
                    class="ab-main"
                    ?disabled=${readonly}
                    @click=${config ? this.preview : this.edit}
                  >
                    ${PlayIcon()}${title}
                  </button>
                  ${readonly ? nothing : html`<button type="button" title=${label('editButton')} aria-label=${label('editButton')} @click=${this.edit}>${SettingsIcon()}</button>`}
                  ${this.message === 'finished' ? html`<span role="status">${label('finished')}</span>` : nothing}
                  ${this.pages.map(page => html`<button type="button" @click=${() => this.std.getOptional(RefNodeSlotsProvider)?.docLinkClicked.next({ pageId: page.id, host: this.host })}>↗ ${page.title}</button>`)}
                </div>`
        }
        ${this.message && this.message !== 'finished' ? html`<div role="alert">${label(this.message)}</div>` : nothing}
      </section>
      <affine-block-selection
        .selected=${watch(this.selected$)}
      ></affine-block-selection>`;
  }
}
