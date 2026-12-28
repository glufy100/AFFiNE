import { getOrCreateI18n } from '@affine/i18n';
import { watch } from '@blocksuite/affine/global/lit';
import { RefNodeSlotsProvider } from '@blocksuite/affine/inlines/reference';
import {
  type DatabaseBlockModel,
  databaseViewWriter,
  type TableBlockModel,
} from '@blocksuite/affine/model';
import { BlockComponent, ConfigExtensionFactory } from '@blocksuite/affine/std';
import type { BlockModel, Store } from '@blocksuite/affine/store';
import { RANGE_SYNC_EXCLUDE_ATTR } from '@blocksuite/std/inline';
import { html, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { Subscription } from 'rxjs';

import {
  renderDatabase,
  renderSync,
  type TitleDraft,
  type TitleSaveStatus,
} from './content';
import { renderDashboard } from './dashboard';
import type { Tile } from './dashboard-data';
import { dashboardSheet, databaseData, tableData } from './dashboard-source';
import { dashboardStyles } from './dashboard-styles';
import { accepts, preview } from './data';
import { renderSchedule } from './gantt';
import {
  createTaskDatabase,
  scheduleDatabase,
  scheduleTable,
} from './gantt-source';
import { ganttStyles } from './gantt-styles';
import { label } from './labels';
import {
  isScheduleLayout,
  layouts,
  type LinkedDataModel,
  type LinkedProps,
  type Order,
  type Source,
} from './model';
import { installWidgetSelection } from './selection';
import {
  type Access,
  authorizeSourceEdit,
  observeSource,
  type SourceServices,
} from './source';
import { styles } from './styles';

export const linkedConfig =
  ConfigExtensionFactory<SourceServices>('affine:linked-data');
const orders: Order[] = ['original', 'asc', 'desc'];
const pageSize = 40;
const stop = (event: Event) => event.stopPropagation();

export class LinkedDataBlock extends BlockComponent<LinkedDataModel> {
  static override styles = [styles, dashboardStyles, ganttStyles];
  private sourceSub?: Subscription;
  private readonly titleDrafts = new Map<string, TitleDraft>();
  private titleSave: TitleSaveStatus = { attempted: false, failed: false };
  private observedPage?: string;
  private access: Access = { status: 'loading' };
  private unwatch?: () => void;
  private sheetProjection?: { store: Store; stop: () => void };
  private choosing = false;
  private taskDatabaseError = false;
  private candidate?: string;
  private search = '';
  private limit = pageSize;

  override connectedCallback() {
    super.connectedCallback();
    this.setAttribute(RANGE_SYNC_EXCLUDE_ATTR, 'true');
    this.contentEditable = 'false';
    installWidgetSelection(this);
    const i18n = getOrCreateI18n();
    const refresh = () => this.requestUpdate();
    i18n.on('languageChanged', refresh);
    this.disposables.add(() => {
      this.stopWatching();
      i18n.off('languageChanged', refresh);
    });
  }

  private stopSheetProjection() {
    this.sheetProjection?.stop();
    this.sheetProjection = undefined;
  }

  private watchSheetProjection(store: Store, services: SourceServices) {
    if (this.sheetProjection?.store === store) return;
    this.stopSheetProjection();
    const stop = this.std
      .getOptional(dashboardSheet.identifier)
      ?.observe?.(store, services, () => this.requestUpdate());
    if (stop) this.sheetProjection = { store, stop };
  }

  private stopWatching() {
    this.stopSheetProjection();
    this.titleDrafts.clear();
    this.titleSave = { attempted: false, failed: false };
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
      if (
        access.status !== 'ready' ||
        this.sheetProjection?.store !== access.store
      )
        this.stopSheetProjection();
      if (
        access.status !== 'ready' ||
        (this.access.status === 'ready' &&
          access.store !== this.access.store) ||
        !access.editable
      ) {
        this.titleDrafts.clear();
        this.titleSave = { attempted: false, failed: false };
      }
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

  private authorize(sourceDocId: string, writable: () => boolean) {
    const services = this.std.getOptional(linkedConfig.identifier);
    return services
      ? authorizeSourceEdit(services, [sourceDocId, this.store.id], writable)
      : Promise.resolve(false);
  }

  private updateView(changes: Partial<LinkedProps>) {
    if (!this.editable()) return;
    if (
      changes.source &&
      (changes.source.docId !== this.model.props.source?.docId ||
        changes.source.blockId !== this.model.props.source?.blockId)
    ) {
      this.titleDrafts.clear();
      this.titleSave = { attempted: false, failed: false };
    }
    this.store.captureSync();
    this.store.updateBlock(this.model, changes);
    this.store.captureSync();
  }

  private pick(page?: string) {
    this.stopSheetProjection();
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

  private get dashboard() {
    return (
      this.model.props.layout === 'dashboard' &&
      this.model.props.kind === 'database'
    );
  }

  private get schedule() {
    return (
      this.model.props.kind === 'database' &&
      isScheduleLayout(this.model.props.layout)
    );
  }

  private acceptsBlock(block: BlockModel) {
    return (
      accepts(block, this.model.props.kind) ||
      ((this.dashboard || this.schedule) && block.flavour === 'affine:table')
    );
  }

  private chooseBlock(block: BlockModel) {
    if (
      !this.editable() ||
      this.access.status !== 'ready' ||
      this.access.store !== block.store ||
      block.store.getModelById(block.id) !== block ||
      !this.acceptsBlock(block)
    )
      return;
    this.updateView({
      source: {
        workspaceId: this.store.workspace.id,
        docId: block.store.id,
        blockId: block.id,
      },
      filter: '',
      tiles: null,
      ganttFields: null,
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
        ? this.dashboard || this.schedule
          ? ['affine:database', 'affine:table']
          : ['affine:database']
        : ['affine:paragraph', 'affine:list', 'affine:code', 'affine:table']
    );
    const items = blocks
      .filter(block => this.acceptsBlock(block))
      .map(block => ({
        name: preview(block),
        action: () => this.chooseBlock(block),
      }));
    const store = this.access.store;
    const sheet = this.std.getOptional(dashboardSheet.identifier);
    if ((this.dashboard || this.schedule) && sheet?.available(store)) {
      items.unshift({
        name: label('sheetSource'),
        action: () => {
          if (this.access.status !== 'ready' || this.access.store !== store)
            return;
          this.updateView({
            source: {
              workspaceId: store.workspace.id,
              docId: store.id,
              blockId: '',
              sheet: true,
            },
            filter: '',
            order: 'original',
            tiles: null,
            ganttFields: null,
          });
          this.finish();
        },
      });
    }
    return html`<div class="ld-tools">
        ${back}<strong
          >${label(this.dashboard || this.schedule ? 'chooseData' : kind === 'database' ? 'chooseDatabase' : 'chooseBlock')}</strong
        >
        ${this.searchBox(label('findBlock'))}
      </div>
      ${this.choices(items, label(this.dashboard || this.schedule ? 'noSources' : kind === 'database' ? 'emptyDB' : 'emptyBlock'))}`;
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

  private viewTools(canSwitch = true, scheduleOnly = false) {
    const { layout, order, filter } = this.model.props;
    return html`<div class="ld-tools">
      <div ?hidden=${!canSwitch} role="group" aria-label=${label('view')}>
        ${layouts
          .filter(item => !scheduleOnly || isScheduleLayout(item))
          .map(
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
    const services = this.std.getOptional(linkedConfig.identifier);
    const authorityEnabled =
      services?.docs.localDatabaseAuthorityEnabled === true;
    const { access } = this;
    if (access.status !== 'ready') return this.message();
    if (source.sheet && services)
      this.watchSheetProjection(access.store, services);
    else this.stopSheetProjection();
    if (this.schedule) {
      const layout = this.model.props.layout;
      const configured = JSON.stringify(this.model.props.ganttFields ?? null);
      if (!isScheduleLayout(layout)) return nothing;
      const block = source.sheet
        ? undefined
        : access.store.getModelById(source.blockId);
      const scheduleColumns = () =>
        block?.flavour === 'affine:database'
          ? JSON.stringify(
              (block as DatabaseBlockModel).props.columns.map(c => [
                c.id,
                c.name,
                c.type,
              ])
            )
          : undefined;
      const configuredColumns = scheduleColumns();
      const writable = () =>
        this.editable() &&
        this.access.status === 'ready' &&
        this.access.store === access.store &&
        this.access.editable &&
        !access.store.readonly &&
        this.model.props.source?.docId === source.docId &&
        this.model.props.source?.blockId === source.blockId &&
        this.model.props.layout === layout &&
        JSON.stringify(this.model.props.ganttFields ?? null) === configured &&
        scheduleColumns() === configuredColumns &&
        !this.choosing &&
        (!block || access.store.getModelById(block.id) === block);
      const sheet = this.std.getOptional(dashboardSheet.identifier);
      const data = source.sheet
        ? sheet?.schedule?.(
            access.store,
            writable,
            {
              docId: this.store.id,
              blockId: this.model.id,
            },
            authorityEnabled
          )
        : block?.flavour === 'affine:database'
          ? scheduleDatabase(
              block as DatabaseBlockModel,
              writable,
              databaseViewWriter(this.store.id, this.model.id),
              authorityEnabled
            )
          : block?.flavour === 'affine:table'
            ? scheduleTable(block as TableBlockModel, writable)
            : undefined;
      if (!data) return this.message();
      const authorize = this.authorize.bind(this, source.docId, writable);
      const guarded = {
        ...data,
        write: data.write
          ? async (...args: Parameters<NonNullable<typeof data.write>>) =>
              (await authorize()) ? data.write?.(...args) : false
          : undefined,
        toggleAuthority: data.toggleAuthority
          ? async (
              ...args: Parameters<NonNullable<typeof data.toggleAuthority>>
            ) => ((await authorize()) ? data.toggleAuthority?.(...args) : false)
          : undefined,
        add: data.add
          ? async (...args: Parameters<NonNullable<typeof data.add>>) =>
              (await authorize()) ? data.add?.(...args) : false
          : undefined,
      };
      return html`<div class="ld-tools">
          <button
            type="button"
            class="ld-open"
            @click=${() =>
              this.std.getOptional(RefNodeSlotsProvider)?.docLinkClicked.next({
                pageId: source.docId,
                params: block ? { blockIds: [block.id] } : undefined,
                host: this.host,
              })}
          >
            ↗ ${access.title || label('empty')}
          </button>
          ${!writable() ? html`<span>${label('readonly')}</span>` : nothing}
        </div>
        ${this.store.readonly ? nothing : this.viewTools(true, source.sheet || block?.flavour !== 'affine:database')}
        ${renderSchedule(
          guarded,
          layout,
          this.model.props.ganttFields,
          this.editable()
            ? fields => this.updateView({ ganttFields: fields })
            : undefined,
          this.model.props.filter,
          JSON.stringify([source.docId, source.blockId, !!source.sheet])
        )}`;
    }
    if (this.dashboard) {
      const db = source.sheet
        ? null
        : access.store.getModelById(source.blockId);
      const sheet = this.std.getOptional(dashboardSheet.identifier);
      const database =
        db?.flavour === 'affine:database'
          ? (db as DatabaseBlockModel)
          : undefined;
      const data = source.sheet
        ? sheet?.read(access.store)
        : database
          ? databaseData(database)
          : db?.flavour === 'affine:table'
            ? tableData(db as TableBlockModel)
            : undefined;
      if (!data) return this.message();
      const save = (tiles: Tile[]) => {
        if (
          this.access === access &&
          this.model.props.source?.blockId === source.blockId &&
          this.model.props.source.docId === source.docId
        )
          this.updateView({ tiles });
      };
      return html`<div class="ld-tools">
          <button
            type="button"
            class="ld-open"
            title=${label('source')}
            @click=${() =>
              this.std.getOptional(RefNodeSlotsProvider)?.docLinkClicked.next({
                pageId: source.docId,
                params: db ? { blockIds: [db.id] } : undefined,
                host: this.host,
              })}
          >
            ↗ ${access.title || label('empty')} /
            ${database?.props.title.toString() || label(source.sheet ? 'sheetSource' : database ? 'empty' : 'sourceTable')}
          </button>
        </div>
        ${this.store.readonly ? nothing : this.viewTools(!!database)}
        ${renderDashboard(data, this.model.props, this.store.readonly ? undefined : save)}`;
    }
    const block = access.store.getModelById(source.blockId);
    if (!block || !this.acceptsBlock(block)) return this.message();
    const db = this.model.props.kind === 'database';
    // Recheck identity on every edit. A delayed blur must never write through
    // an old selection after changing the source or losing access.
    const writable = () =>
      this.editable() &&
      this.access.status === 'ready' &&
      this.access.store === access.store &&
      this.access.editable &&
      this.store.getModelById(this.model.id) === this.model &&
      !access.store.readonly &&
      access.store.getModelById(block.id) === block &&
      this.model.props.source?.docId === access.store.id &&
      this.model.props.source?.blockId === block.id &&
      !this.choosing;
    const authorize = this.authorize.bind(this, source.docId, writable);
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
      ${
        db
          ? renderDatabase(
              block as DatabaseBlockModel,
              this.model.props,
              writable,
              authorize,
              databaseViewWriter(this.store.id, this.model.id),
              this.titleDrafts,
              this.titleSave,
              () =>
                services
                  ? services.docs.waitForLocalDocumentWrite(
                      access.store.spaceDoc.guid
                    )
                  : Promise.reject(new Error('Source unavailable')),
              () => this.requestUpdate(),
              authorityEnabled
            )
          : renderSync(
              block,
              writable,
              authorize,
              databaseViewWriter(this.store.id, this.model.id),
              authorityEnabled
            )
      }`;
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
            >${label(this.schedule ? this.model.props.layout : this.dashboard ? 'dashboard' : kind === 'database' ? 'linked' : 'synced')}</strong
          >
          ${
            readonly
              ? nothing
              : html` ${
                    this.schedule && !source
                      ? html`<button
                          type="button"
                          @click=${(event: Event) => {
                            const button =
                              event.currentTarget as HTMLButtonElement;
                            if (button.disabled || this.model.props.source)
                              return;
                            button.disabled = true;
                            this.taskDatabaseError = false;
                            try {
                              if (createTaskDatabase(this.store, this.model))
                                this.finish();
                              else this.taskDatabaseError = true;
                            } catch {
                              this.taskDatabaseError = true;
                            } finally {
                              if (this.taskDatabaseError)
                                button.disabled = false;
                              this.requestUpdate();
                            }
                          }}
                        >
                          ${label('ganttCreate')}
                        </button>`
                      : nothing
                  }
                  ${source ? html`<button type="button" @click=${() => (picking ? this.finish() : this.pick())}>${label(picking ? 'cancel' : 'change')}</button>` : nothing}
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
        ${this.taskDatabaseError && !source ? html`<p role="status">${label('ganttCreateFailed')}</p>` : nothing}
        ${
          !services
            ? html`<p>${label('missing')}</p>`
            : picking
              ? keyed(this.candidate, this.picker(services))
              : valid
                ? keyed(source.blockId, this.linked(source))
                : html`<p>${label('missing')}</p>`
        }
      </section>
      <affine-block-selection
        .selected=${watch(this.selected$)}
      ></affine-block-selection>`;
  }
}
