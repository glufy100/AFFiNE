import { getOrCreateI18n } from '@affine/i18n';
import { RefNodeSlotsProvider } from '@blocksuite/affine/inlines/reference';
import type { DatabaseBlockModel } from '@blocksuite/affine/model';
import { BlockComponent, ConfigExtensionFactory } from '@blocksuite/affine/std';
import type { BlockModel } from '@blocksuite/affine/store';
import { RANGE_SYNC_EXCLUDE_ATTR } from '@blocksuite/std/inline';
import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Subscription } from 'rxjs';

import { renderDatabase, renderSync } from './content';
import { accepts, preview } from './data';
import { label } from './labels';
import {
  layouts,
  type LinkedDataModel,
  type LinkedProps,
  type Order,
  type Source,
} from './model';
import { type Access, observeSource, type SourceServices } from './source';
import { styles } from './styles';

export const linkedConfig =
  ConfigExtensionFactory<SourceServices>('affine:linked-data');
const orders: Order[] = ['original', 'asc', 'desc'];
const pageSize = 40;
const stop = (event: Event) => event.stopPropagation();

export class LinkedDataBlock extends BlockComponent<LinkedDataModel> {
  static override styles = styles;
  private sourceSub?: Subscription;
  private observedPage?: string;
  private access: Access = { status: 'loading' };
  private unwatch?: () => void;
  private choosing = false;
  private candidate?: string;
  private search = '';
  private limit = pageSize;

  override connectedCallback() {
    super.connectedCallback();
    this.setAttribute(RANGE_SYNC_EXCLUDE_ATTR, 'true');
    this.contentEditable = 'false';
    const i18n = getOrCreateI18n();
    const refresh = () => this.requestUpdate();
    i18n.on('languageChanged', refresh);
    this.disposables.add(() => {
      this.stopWatching();
      i18n.off('languageChanged', refresh);
    });
  }

  private stopWatching() {
    this.sourceSub?.unsubscribe();
    this.sourceSub = undefined;
    this.unwatch?.();
    this.unwatch = undefined;
    this.observedPage = undefined;
    this.access = { status: 'loading' };
  }

  private watchPage(id: string | undefined, services?: SourceServices) {
    if (this.observedPage === id) return;
    this.stopWatching();
    if (!id || !services) return;
    this.observedPage = id;
    const setAccess = (access: Access) => {
      this.unwatch?.();
      this.unwatch = undefined;
      this.access = access;
      if (access.status === 'ready') {
        const doc = access.store.spaceDoc;
        const refresh = () => this.requestUpdate();
        doc.on('afterTransaction', refresh);
        this.unwatch = () => doc.off('afterTransaction', refresh);
      }
      this.requestUpdate();
    };
    this.sourceSub = observeSource(services, id).subscribe({
      next: setAccess,
      error: () => setAccess({ status: 'unavailable' }),
    });
  }

  private editable() {
    return (
      this.isConnected &&
      !this.store.readonly &&
      this.store.getModelById(this.model.id) === this.model
    );
  }

  private updateView(changes: Partial<LinkedProps>) {
    if (!this.editable()) return;
    this.store.captureSync();
    this.store.updateBlock(this.model, changes);
    this.store.captureSync();
  }

  private pick(page?: string) {
    this.choosing = true;
    this.search = '';
    this.limit = pageSize;
    this.candidate = page;
    this.requestUpdate();
  }

  private finish() {
    this.choosing = false;
    this.candidate = undefined;
    this.search = '';
    this.requestUpdate();
  }

  private chooseBlock(block: BlockModel) {
    if (
      !this.editable() ||
      this.access.status !== 'ready' ||
      this.access.store !== block.store ||
      block.store.getModelById(block.id) !== block ||
      !accepts(block, this.model.props.kind)
    )
      return;
    this.updateView({
      source: {
        workspaceId: this.store.workspace.id,
        docId: block.store.id,
        blockId: block.id,
      },
      filter: '',
      order: 'original',
    });
    this.finish();
  }

  private searchBox(placeholder: string) {
    return html`<input
      type="search"
      aria-label=${placeholder}
      placeholder=${placeholder}
      .value=${this.search}
      @input=${(event: Event) => {
        this.search = (event.currentTarget as HTMLInputElement).value;
        this.limit = pageSize;
        this.requestUpdate();
      }}
    />`;
  }

  private choices(
    items: { name: string; action: () => void }[],
    empty: string
  ) {
    const query = this.search.trim().toLocaleLowerCase();
    const matches = items.filter(item =>
      item.name.toLocaleLowerCase().includes(query)
    );
    return html`<div class="ld-choices">
      ${
        matches.length
          ? matches
              .slice(0, this.limit)
              .map(
                item => html` <button type="button" @click=${item.action}>
                  ${item.name}
                </button>`
              )
          : html`<p>${empty}</p>`
      }
      ${
        matches.length > this.limit
          ? html`<button
              type="button"
              @click=${() => {
                this.limit += pageSize;
                this.requestUpdate();
              }}
            >
              ${label('more')}
            </button>`
          : nothing
      }
    </div>`;
  }

  private picker(services: SourceServices) {
    if (!this.candidate) {
      const { list } = services.docs;
      const ids = list.nonTrashDocsIds$.value;
      const ordered = [
        this.store.id,
        ...ids.filter(id => id !== this.store.id),
      ];
      const pages = ordered.map(id => {
        const title = list.doc$(id).value?.title$.value || label('empty');
        return {
          name:
            id === this.store.id ? label('thisPage') + ' · ' + title : title,
          action: () => this.pick(id),
        };
      });
      return html`<div class="ld-tools">
          <strong>${label('choosePage')}</strong
          >${this.searchBox(label('find'))}
        </div>
        ${this.choices(pages, label('emptyPage'))}`;
    }
    const back = html`<button type="button" @click=${() => this.pick()}>
      ← ${label('back')}
    </button>`;
    if (this.access.status !== 'ready') return html`${back}${this.message()}`;
    const { kind } = this.model.props;
    const blocks = this.access.store.getModelsByFlavour(
      kind === 'database'
        ? ['affine:database']
        : ['affine:paragraph', 'affine:list', 'affine:code', 'affine:table']
    );
    const items = blocks
      .filter(block => accepts(block, kind))
      .map(block => ({
        name: preview(block),
        action: () => this.chooseBlock(block),
      }));
    return html`<div class="ld-tools">
        ${back}<strong
          >${label(kind === 'database' ? 'chooseDatabase' : 'chooseBlock')}</strong
        >
        ${this.searchBox(label('findBlock'))}
      </div>
      ${this.choices(items, label(kind === 'database' ? 'emptyDB' : 'emptyBlock'))}`;
  }

  private message() {
    if (this.access.status === 'loading')
      return html`<p role="status">${label('pending')}</p>`;
    return html`<p role="status">
      ${label('missing')}
      <button
        type="button"
        @click=${() => {
          this.stopWatching();
          this.requestUpdate();
        }}
      >
        ${label('retry')}
      </button>
    </p>`;
  }

  private viewTools() {
    const { layout, order, filter } = this.model.props;
    return html`<div class="ld-tools">
      <div role="group" aria-label=${label('view')}>
        ${layouts.map(
          item => html`<button
            type="button"
            aria-pressed=${layout === item ? 'true' : 'false'}
            @click=${() => this.updateView({ layout: item })}
          >
            ${label(item)}
          </button>`
        )}
      </div>
      <input
        type="search"
        placeholder=${label('filter')}
        aria-label=${label('filter')}
        .value=${filter}
        @input=${(e: Event) => {
          if (this.editable())
            this.store.updateBlock(this.model, {
              filter: (e.currentTarget as HTMLInputElement).value,
            });
        }}
      />
      ${filter ? html`<button type="button" aria-label=${label('reset')} @click=${() => this.updateView({ filter: '' })}>×</button>` : nothing}
      <select
        aria-label=${label('sort')}
        @change=${(e: Event) => this.updateView({ order: (e.currentTarget as HTMLSelectElement).value as Order })}
      >
        ${orders.map(item => html`<option value=${item} ?selected=${item === order}>${label(item)}</option>`)}
      </select>
    </div>`;
  }

  private linked(source: Source) {
    const { access } = this;
    if (access.status !== 'ready') return this.message();
    const block = access.store.getModelById(source.blockId);
    if (!block || !accepts(block, this.model.props.kind)) return this.message();
    const db = this.model.props.kind === 'database';
    // Recheck identity on every edit. A delayed blur must never write through
    // an old selection after changing the source or losing access.
    const writable = () =>
      this.editable() &&
      this.access === access &&
      access.editable &&
      !access.store.readonly &&
      access.store.getModelById(block.id) === block &&
      this.model.props.source?.docId === access.store.id &&
      this.model.props.source?.blockId === block.id &&
      !this.choosing;
    const open = () =>
      this.std.getOptional(RefNodeSlotsProvider)?.docLinkClicked.next({
        pageId: source.docId,
        params: { blockIds: [block.id] },
        host: this.host,
      });
    return html`<div class="ld-tools">
        <button
          class="ld-open"
          type="button"
          title=${label('source')}
          @click=${open}
        >
          ↗
          ${access.title || label('empty')}${db ? ' / ' + ((block as DatabaseBlockModel).props.title.toString() || label('empty')) : ''}
        </button>
        ${!writable() ? html`<span>${label('readonly')}</span>` : nothing}
      </div>
      ${db && !this.store.readonly ? this.viewTools() : nothing}
      ${db ? renderDatabase(block as DatabaseBlockModel, this.model.props, writable) : renderSync(block, writable)}`;
  }

  override renderBlock() {
    const services = this.std.getOptional(linkedConfig.identifier);
    const { kind, source } = this.model.props;
    const readonly = this.store.readonly$.value;
    const picking = !readonly && (!source || this.choosing);
    const valid = source?.workspaceId === this.store.workspace.id;
    const page = picking ? this.candidate : valid ? source.docId : undefined;
    this.watchPage(services ? page : undefined, services ?? undefined);
    const remove = () => {
      if (!this.editable()) return;
      this.store.captureSync();
      this.store.deleteBlock(this.model);
    };
    return html`<section
      class="ld-panel"
      contenteditable="false"
      @keydown=${stop}
      @copy=${stop}
      @cut=${stop}
      @paste=${stop}
    >
      <header class="ld-tools">
        <strong title=${label('editInfo')}
          >${label(kind === 'database' ? 'linked' : 'synced')}</strong
        >
        ${
          readonly
            ? nothing
            : html` ${source ? html`<button type="button" @click=${() => (picking ? this.finish() : this.pick())}>${label(picking ? 'cancel' : 'change')}</button>` : nothing}
                <button
                  type="button"
                  aria-label=${label('remove')}
                  title=${label('remove')}
                  @click=${remove}
                >
                  ×
                </button>`
        }
      </header>
      ${
        !services
          ? html`<p>${label('missing')}</p>`
          : picking
            ? keyed(this.candidate, this.picker(services))
            : valid
              ? keyed(source.blockId, this.linked(source))
              : html`<p>${label('missing')}</p>`
      }
    </section>`;
  }
}
