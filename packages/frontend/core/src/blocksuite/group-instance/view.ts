import { spreadsheetMap } from '@affine/core/modules/doc/spreadsheet-storage';
import { getOrCreateI18n, I18n, type I18nFuncs } from '@affine/i18n';
import {
  EdgelessCRUDIdentifier,
  getSurfaceBlock,
} from '@blocksuite/affine/blocks/surface';
import { menu } from '@blocksuite/affine/components/context-menu';
import {
  type ViewExtensionContext,
  ViewExtensionProvider,
} from '@blocksuite/affine/ext-loader';
import { Bound } from '@blocksuite/affine/global/gfx';
import { RefNodeSlotsProvider } from '@blocksuite/affine/inlines/reference';
import {
  ColorScheme,
  GroupElementModel,
  ShapeType,
} from '@blocksuite/affine/model';
import { ThemeProvider } from '@blocksuite/affine/shared/services';
import {
  BlockComponent,
  BlockViewExtension,
  FlavourExtension,
  toGfxBlockComponent,
} from '@blocksuite/affine/std';
import {
  GfxControllerIdentifier,
  GfxViewInteractionExtension,
} from '@blocksuite/affine/std/gfx';
import { QuickToolExtension } from '@blocksuite/affine/widgets/edgeless-toolbar';
import { LinkBlockIcon } from '@blocksuite/icons/lit';
import { RANGE_SYNC_EXCLUDE_ATTR } from '@blocksuite/std/inline';
import { css, html, nothing, svg } from 'lit';
import { literal } from 'lit/static-html.js';
import { Subscription } from 'rxjs';

import { editSheet } from '../../components/spreadsheet/sheet-history';
import { linkedConfig } from '../linked-data/block';
import {
  type Access,
  authorizeSourceEdit,
  observeSource,
  type SourceServices,
} from '../linked-data/source';
import { captureGroupCell, groupCellReference } from './cell-edit';
import { collectGroupBindings, GroupLiveSources } from './live-bindings';
import {
  type ComponentBounds,
  componentInstanceFlavour,
  type ComponentInstanceModel,
  type ComponentSource,
  validComponentSource,
} from './model';
import {
  captureGroupGeometry,
  captureGroupLabel,
  captureGroupShapeProperty,
  groupBindingMembers,
  type GroupProjection,
  type GroupShapeField,
  inspectGroup,
  type ProjectedShape,
  projectGroup,
} from './projection';

type Label = keyof I18nFuncs extends infer K
  ? K extends `com.affine.component-instance.${infer Name}`
    ? Name
    : never
  : never;
const label = (key: Label) => I18n[`com.affine.component-instance.${key}`]();

function drawShape(shape: ProjectedShape) {
  const { x, y, width: w, height: h } = shape.bounds;
  const style = {
    fill: shape.fill,
    stroke: shape.stroke,
  };
  const graphic =
    shape.shape === ShapeType.Ellipse
      ? svg`<ellipse cx=${x + w / 2} cy=${y + h / 2} rx=${w / 2}
          ry=${h / 2} fill=${style.fill} stroke=${style.stroke} />`
      : shape.shape === ShapeType.Diamond
        ? svg`<polygon points=${`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`}
          fill=${style.fill} stroke=${style.stroke} />`
        : shape.shape === ShapeType.Triangle
          ? svg`<polygon points=${`${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`}
              fill=${style.fill} stroke=${style.stroke} />`
          : svg`<rect x=${x} y=${y} width=${w} height=${h} rx=${shape.radius}
              fill=${style.fill} stroke=${style.stroke} />`;
  const maxLine = Math.max(1, Math.floor(w / (shape.fontSize * 0.6)));
  const lines = shape.label
    .split('\n')
    .flatMap(line => {
      const parts = [];
      for (let i = 0; i < Math.max(1, line.length); i += maxLine)
        parts.push(line.slice(i, i + maxLine));
      return parts;
    })
    .slice(0, Math.max(1, Math.min(6, Math.floor(h / shape.fontSize))));
  return svg`<g transform=${`rotate(${shape.rotate} ${x + w / 2} ${y + h / 2})`}
      stroke-width=${shape.width} stroke-dasharray=${shape.dash ? '6 4' : 'none'}>
      ${graphic}
      <text x=${x + w / 2} y=${y + h / 2 - ((lines.length - 1) * shape.fontSize) / 2}
        fill=${shape.color} stroke="none" text-anchor="middle"
        dominant-baseline="middle" font-size=${shape.fontSize}>
        ${lines.map((line, index) => svg`<tspan x=${x + w / 2} dy=${index ? shape.fontSize : 0}>${line}</tspan>`)}
      </text>
    </g>`;
}

export function renderGroupProjection(projection: GroupProjection) {
  const { x, y, width, height } = projection.bounds;
  return html`<svg
    class="projection"
    viewBox=${`${x} ${y} ${width} ${height}`}
    preserveAspectRatio="xMidYMid meet"
    role="img"
    aria-label=${label('heading')}
  >
    ${projection.connectors.map(edge => {
      const middle = edge.points[Math.floor(edge.points.length / 2)];
      return svg`<g>
        <polyline points=${edge.points.map(point => point.join(',')).join(' ')}
          fill="none" stroke=${edge.stroke} stroke-width=${edge.width}
          stroke-dasharray=${edge.dash ? '6 4' : 'none'}/>
        ${
          edge.label
            ? svg`<text x=${middle[0]} y=${middle[1] - 8}
            fill="currentColor" text-anchor="middle" font-size="12">${edge.label}</text>`
            : nothing
        }
      </g>`;
    })}
    ${projection.shapes.map(drawShape)}
  </svg>`;
}

type DraftBase = {
  source: ComponentSource;
  sourceStore: Access & { status: 'ready' };
  memberId: string;
};
type ValueDraft = DraftBase & {
  capture: NonNullable<ReturnType<typeof captureGroupLabel>>;
  field: 'label' | GroupShapeField;
  value: string;
};
type GeometryDraft = DraftBase & {
  capture: NonNullable<ReturnType<typeof captureGroupGeometry>>;
  field: 'geometry';
  value: Record<keyof ComponentBounds, string>;
};
type LinkedCellDraft = DraftBase & {
  field: 'linkedCell';
  value: string;
  capture: NonNullable<ReturnType<typeof captureGroupCell>>;
  transact: (edit: () => void) => void;
};
type Draft = ValueDraft | GeometryDraft | LinkedCellDraft;
const geometryFields = [
  { key: 'x', name: 'geometryX', min: -1_000_000, max: 1_000_000 },
  { key: 'y', name: 'geometryY', min: -1_000_000, max: 1_000_000 },
  { key: 'width', name: 'geometryWidth', min: 10, max: 10_000 },
  { key: 'height', name: 'geometryHeight', min: 10, max: 10_000 },
] as const;

function requestedGeometry(draft: GeometryDraft): ComponentBounds | undefined {
  const result: ComponentBounds = { x: 0, y: 0, width: 0, height: 0 };
  for (const { key, min, max } of geometryFields) {
    const raw = draft.value[key];
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw)) return;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) return;
    result[key] = n;
  }
  return result;
}

const stop = (event: Event) => event.stopPropagation();

class ComponentInstanceBlock extends BlockComponent<ComponentInstanceModel> {
  static override styles = css`
    affine-component-instance {
      height: 100%;
      width: 100%;
      display: block;
    }
    .group-instance {
      width: 100%;
      height: 100%;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      background: var(--affine-background-primary-color);
      border: 1px solid var(--affine-border-color);
      border-radius: 8px;
      padding: 8px;
      gap: 5px;
      overflow: hidden;
      color: var(--affine-text-primary-color);
    }
    .component-toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      align-items: center;
    }
    .component-toolbar strong {
      font-size: 12px;
      margin-right: auto;
    }
    .component-toolbar button,
    .group-instance button {
      font: inherit;
      font-size: 12px;
      color: inherit;
      border: 1px solid var(--affine-border-color);
      background: var(--affine-background-secondary-color);
      border-radius: 4px;
      padding: 4px 6px;
      cursor: pointer;
    }
    .group-instance input,
    .group-instance select {
      width: 100%;
      box-sizing: border-box;
      color: inherit;
      font: inherit;
      border: 1px solid var(--affine-border-color);
      border-radius: 4px;
      padding: 4px;
      background: var(--affine-background-primary-color);
    }
    .group-body {
      min-height: 0;
      flex: 1;
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .projection {
      flex: 1;
      width: 100%;
      min-height: 0;
      display: block;
    }
    .component-hint {
      font-size: 10px;
      color: var(--affine-text-secondary-color);
    }
    .component-choice {
      text-align: left;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .component-geometry {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
    }
    .component-geometry label {
      font-size: 11px;
    }
    .component-error {
      color: var(--affine-error-color, #b91c1c);
    }
  `;

  private readonly live = new GroupLiveSources(() => this.requestUpdate());
  private observedDoc?: string;
  private sourceSub?: Subscription;
  private pageSub?: Subscription;
  private unwatch?: () => void;
  private access: Access = { status: 'loading' };
  private candidate?: string;
  private choosing = false;
  private pageLimit = 40;
  private groupOffset = 0;
  private draft?: Draft;
  private editing: false | 'label' | 'style' | 'geometry' | 'linkedCell' =
    false;
  private error = false;
  private pending = false;
  private pageKeys = '';

  override connectedCallback() {
    super.connectedCallback();
    this.setAttribute(RANGE_SYNC_EXCLUDE_ATTR, 'true');
    this.contentEditable = 'false';
    const i18n = getOrCreateI18n();
    const refresh = () => this.requestUpdate();
    i18n.on('languageChanged', refresh);
    const theme = this.std.getOptional(ThemeProvider);
    if (theme) this.disposables.add(theme.theme$.subscribe(refresh));
    const services = this.services;
    if (services) {
      for (const permission of ['Doc_Read', 'Doc_Update'] as const) {
        this.disposables.add(
          services.guard.can$(permission, this.store.id).subscribe(refresh)
        );
        services.guard.revalidateCan(permission, this.store.id);
      }
    }
    this.disposables.add(() => {
      this.stopSource();
      this.stopPages();
      i18n.off('languageChanged', refresh);
    });
  }

  private get services(): SourceServices | undefined {
    return this.std.getOptional(linkedConfig.identifier) ?? undefined;
  }

  private editable() {
    return (
      this.isConnected &&
      !this.store.readonly &&
      !this.model.isLocked() &&
      this.store.getModelById(this.model.id) === this.model
    );
  }

  private stopSource() {
    this.live.close();
    this.sourceSub?.unsubscribe();
    this.sourceSub = undefined;
    this.unwatch?.();
    this.unwatch = undefined;
    this.observedDoc = undefined;
    this.access = { status: 'loading' };
    this.draft = undefined;
    this.editing = false;
  }

  private observe(id: string | undefined) {
    if (this.observedDoc === id) return;
    this.stopSource();
    const services = this.services;
    if (!services || !id) return;
    this.observedDoc = id;
    const receive = (access: Access) => {
      this.unwatch?.();
      this.unwatch = undefined;
      if (
        access.status !== 'ready' ||
        !access.editable ||
        (this.access.status === 'ready' && this.access.store !== access.store)
      ) {
        this.draft = undefined;
        this.editing = false;
      }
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
      next: receive,
      error: () => receive({ status: 'unavailable' }),
    });
  }

  private stopPages() {
    this.pageSub?.unsubscribe();
    this.pageSub = undefined;
    this.pageKeys = '';
  }

  private pages(services: SourceServices) {
    // Names of forbidden or unknown pages are never rendered. A picker opens
    // no documents except the single explicit selection.
    const others = services.docs.list.nonTrashDocsIds$.value.filter(
      id => id !== this.store.id
    );
    const ids = [this.store.id, ...others].slice(0, this.pageLimit);
    const key = JSON.stringify(ids);
    if (key !== this.pageKeys) {
      this.stopPages();
      this.pageKeys = key;
      const subscription = new Subscription();
      this.pageSub = subscription;
      for (const id of ids) {
        const allowed = services.guard.can$('Doc_Read', id);
        subscription.add(allowed.subscribe(() => this.requestUpdate()));
        services.guard.revalidateCan('Doc_Read', id);
      }
    }
    return {
      ids: ids.filter(id => services.guard.can$('Doc_Read', id).value === true),
      more: ids.length < others.length + 1,
    };
  }

  private sameSource(source: ComponentSource) {
    const ref = this.model.props.source;
    return (
      validComponentSource(ref, this.store.workspace.id) &&
      ref.docId === source.docId &&
      ref.groupId === source.groupId
    );
  }

  private sourceReady(
    source: ComponentSource,
    access: Access & { status: 'ready' }
  ) {
    const services = this.services;
    return (
      !!services &&
      this.isConnected &&
      this.sameSource(source) &&
      !this.choosing &&
      this.access.status === 'ready' &&
      this.access.store === access.store &&
      services.docs.list.nonTrashDocsIds$.value.includes(source.docId) &&
      services.guard.can$('Doc_Read', source.docId).value === true
    );
  }

  private async selectGroup(groupId: string) {
    const services = this.services;
    const access = this.access;
    const docId = this.candidate;
    if (!services || !docId || access.status !== 'ready' || this.pending)
      return;
    const current = () =>
      this.editable() &&
      this.choosing &&
      this.candidate === docId &&
      this.access.status === 'ready' &&
      this.access.store === access.store &&
      services.docs.list.nonTrashDocsIds$.value.includes(docId) &&
      services.guard.can$('Doc_Read', docId).value === true;
    this.pending = true;
    this.error = false;
    try {
      if (
        !current() ||
        !(await services.guard.can('Doc_Read', docId)) ||
        !(await authorizeSourceEdit(services, [this.store.id], current)) ||
        !current() ||
        !inspectGroup(access.store, groupId)
      ) {
        this.error = true;
        return;
      }
      this.store.captureSync();
      this.store.updateBlock(this.model, {
        source: { workspaceId: this.store.workspace.id, docId, groupId },
      });
      this.store.captureSync();
      this.choosing = false;
      this.candidate = undefined;
    } catch {
      this.error = true;
    } finally {
      this.pending = false;
      this.requestUpdate();
    }
  }

  private choose() {
    this.live.close();
    this.choosing = true;
    this.candidate = undefined;
    this.pageLimit = 40;
    this.groupOffset = 0;
    this.error = false;
    this.draft = undefined;
    this.editing = false;
    this.requestUpdate();
  }

  private openDefinition(
    source: ComponentSource,
    access: Access & { status: 'ready' }
  ) {
    const services = this.services;
    if (!services) return;
    void services.guard
      .can('Doc_Read', source.docId)
      .then(allowed => {
        if (
          !allowed ||
          !this.sourceReady(source, access) ||
          !inspectGroup(access.store, source.groupId)
        )
          return;
        this.std.getOptional(RefNodeSlotsProvider)?.docLinkClicked.next({
          pageId: source.docId,
          params: { mode: 'edgeless', elementIds: [source.groupId] },
          host: this.host,
        });
      })
      .catch(() => {
        this.error = true;
        this.requestUpdate();
      });
  }

  private editLabel(
    source: ComponentSource,
    access: Access & { status: 'ready' },
    memberId: string
  ) {
    if (
      !this.sourceReady(source, access) ||
      !this.editable() ||
      !access.editable ||
      access.store.readonly
    )
      return;
    const capture = captureGroupLabel(access.store, source.groupId, memberId);
    if (!capture) return;
    this.draft = {
      source,
      sourceStore: access,
      capture,
      memberId,
      field: 'label',
      value: capture.expected,
    };
    this.error = false;
    this.requestUpdate();
  }

  private editStyle(
    source: ComponentSource,
    access: Access & { status: 'ready' },
    memberId: string,
    field: GroupShapeField
  ) {
    if (
      !this.sourceReady(source, access) ||
      !this.editable() ||
      !access.editable ||
      access.store.readonly
    )
      return;
    const capture = captureGroupShapeProperty(
      access.store,
      source.groupId,
      memberId,
      field,
      this.std.getOptional(ThemeProvider)?.theme ?? ColorScheme.Light
    );
    if (!capture) return;
    this.draft = {
      source,
      sourceStore: access,
      capture,
      memberId,
      field,
      value: capture.expected,
    };
    this.error = false;
    this.requestUpdate();
  }

  private editGeometry(
    source: ComponentSource,
    access: Access & { status: 'ready' },
    memberId: string
  ) {
    if (
      !this.sourceReady(source, access) ||
      !this.editable() ||
      !access.editable ||
      access.store.readonly
    )
      return;
    const capture = captureGroupGeometry(
      access.store,
      source.groupId,
      memberId
    );
    if (!capture) return;
    const { x, y, width, height } = capture.expected;
    this.draft = {
      source,
      sourceStore: access,
      capture,
      memberId,
      field: 'geometry',
      value: {
        x: String(x),
        y: String(y),
        width: String(width),
        height: String(height),
      },
    };
    this.error = false;
    this.requestUpdate();
  }

  private captureLinked(
    source: ComponentSource,
    access: Access & { status: 'ready' },
    bindingKey: string
  ) {
    const services = this.services;
    const currentView = () =>
      !!services &&
      this.sourceReady(source, access) &&
      this.editable() &&
      this.access.status === 'ready' &&
      this.access.editable &&
      services.guard.can$('Doc_Update', source.docId).value === true &&
      services.guard.can$('Doc_Read', this.store.id).value === true &&
      services.guard.can$('Doc_Update', this.store.id).value === true &&
      services.docs.list.nonTrashDocsIds$.value.includes(this.store.id);
    if (!currentView()) return;
    const ref = groupCellReference(access.store, source.groupId, bindingKey);
    if (!ref) return;
    const lease = this.live.editableSheet(ref.sourceDocId);
    if (!lease) return;
    const capture = captureGroupCell(
      access.store,
      source.groupId,
      bindingKey,
      lease.source,
      () => currentView() && lease.current(),
      JSON.stringify([
        this.store.id,
        'group-instance:' + this.model.id + ':' + bindingKey,
        ref.cell,
      ])
    );
    if (!capture) return;
    const map = spreadsheetMap(lease.source.spaceDoc);
    return {
      capture,
      transact: (edit: () => void) => {
        editSheet(map, edit);
      },
    };
  }

  private editLinked(
    source: ComponentSource,
    access: Access & { status: 'ready' },
    bindingKey: string,
    memberId: string
  ) {
    const captured = this.captureLinked(source, access, bindingKey);
    if (!captured) return;
    this.draft = {
      source,
      sourceStore: access,
      memberId,
      field: 'linkedCell',
      value: captured.capture.expected,
      ...captured,
    };
    this.error = false;
    this.requestUpdate();
  }

  private async saveDraft() {
    const draft = this.draft;
    const services = this.services;
    if (!draft || !services || this.pending) return;
    const current = () =>
      this.draft === draft &&
      this.editable() &&
      this.sourceReady(draft.source, draft.sourceStore) &&
      this.access.status === 'ready' &&
      this.access.editable &&
      (draft.field !== 'linkedCell' || draft.capture.current());
    // Capture exactly what the user submitted, not a later input event
    // occurring while the asynchronous permission refresh is in flight.
    const desired =
      draft.field === 'geometry' ? requestedGeometry(draft) : draft.value;
    if (desired === undefined) {
      this.error = true;
      this.requestUpdate();
      return;
    }
    this.pending = true;
    this.requestUpdate();
    try {
      const permitted =
        (await authorizeSourceEdit(
          services,
          [
            draft.source.docId,
            this.store.id,
            ...(draft.field === 'linkedCell'
              ? [draft.capture.sourceDocId]
              : []),
          ],
          current
        )) && current();
      const ok =
        permitted &&
        (draft.field === 'geometry'
          ? typeof desired !== 'string' && draft.capture.write(desired)
          : typeof desired === 'string' &&
            (draft.field === 'linkedCell'
              ? draft.capture.write(desired, draft.transact)
              : draft.capture.write(desired)));
      this.error = !ok;
      if (this.draft === draft) this.draft = undefined;
    } catch {
      this.error = true;
      this.draft = undefined;
    } finally {
      this.pending = false;
      this.requestUpdate();
    }
  }

  private picker(services: SourceServices) {
    if (!this.candidate) {
      const { ids, more } = this.pages(services);
      return html`<strong>${label('choosePage')}</strong>
        <select
          aria-label=${label('choosePage')}
          @change=${(event: Event) => {
            this.candidate =
              (event.currentTarget as HTMLSelectElement).value || undefined;
            this.groupOffset = 0;
            this.requestUpdate();
          }}
        >
          <option value="">${label('select')}</option>
          ${ids.map(id => html`<option value=${id}>${services.docs.list.doc$(id).value?.title$.value || label('heading')}</option>`)}
        </select>
        ${
          more
            ? html`<button
                @click=${() => {
                  this.pageLimit += 40;
                  this.requestUpdate();
                }}
              >
                ${label('more')}
              </button>`
            : nothing
        }`;
    }
    this.stopPages();
    const back = html`<button
      @click=${() => {
        this.candidate = undefined;
        this.groupOffset = 0;
        this.requestUpdate();
      }}
    >
      ${label('back')}
    </button>`;
    const access = this.access;
    if (access.status !== 'ready') return html`${back}${this.message()}`;
    const surface = getSurfaceBlock(access.store);
    const candidates = (surface?.elementModels ?? []).filter(
      (element): element is GroupElementModel =>
        element instanceof GroupElementModel
    );
    const groupPageSize = 40;
    const offset = Math.min(
      this.groupOffset,
      Math.max(
        0,
        Math.floor((candidates.length - 1) / groupPageSize) * groupPageSize
      )
    );
    this.groupOffset = offset;
    const groups = candidates
      .slice(offset, offset + groupPageSize)
      .filter(group => inspectGroup(access.store, group.id));
    return html`${back}<strong>${label('chooseGroup')}</strong>
      ${
        groups.length
          ? groups.map(
              (group, i) => html`<button
                class="component-choice"
                ?disabled=${this.pending}
                @click=${() => this.selectGroup(group.id)}
              >
                ${group.title?.toString().slice(0, 120) || label('group') + ' ' + (i + 1)}
              </button>`
            )
          : html`<p>${label('empty')}</p>`
      }
      <div class="component-toolbar">
        ${
          offset > 0
            ? html`<button
                @click=${() => {
                  this.groupOffset = offset - groupPageSize;
                  this.requestUpdate();
                }}
              >
                ${label('previousGroups')}
              </button>`
            : nothing
        }
        ${
          offset + groupPageSize < candidates.length
            ? html`<button
                @click=${() => {
                  this.groupOffset = offset + groupPageSize;
                  this.requestUpdate();
                }}
              >
                ${label('moreGroups')}
              </button>`
            : nothing
        }
      </div>
      <small class="component-hint">${label('unsupported')}</small>`;
  }

  private message() {
    return html`<p role="status">
      ${this.access.status === 'loading' ? label('loading') : label('missing')}
    </p>`;
  }

  private linked(source: ComponentSource) {
    const access = this.access;
    const services = this.services;
    if (
      !services ||
      access.status !== 'ready' ||
      !this.sourceReady(source, access)
    ) {
      this.live.close();
      return this.message();
    }
    const members = groupBindingMembers(access.store, source.groupId);
    if (!members) {
      this.live.close();
      return html`<p role="status">${label('missing')}</p>`;
    }
    const live = this.live.project(
      access.store,
      source.groupId,
      members,
      services
    );
    const project = projectGroup(
      access.store,
      source.groupId,
      this.std.getOptional(ThemeProvider)?.theme ?? ColorScheme.Light,
      live
    );
    if (!project) return html`<p role="status">${label('missing')}</p>`;
    const writable =
      this.editable() && access.editable && !access.store.readonly;
    if (!writable) {
      this.draft = undefined;
      this.editing = false;
    }
    if (this.draft?.field === 'linkedCell' && !this.draft.capture.current())
      this.draft = undefined;
    const draft = this.draft;
    return html`<div class="component-toolbar">
        <button @click=${() => this.openDefinition(source, access)}>
          ${label('open')}
        </button>
        ${
          writable && project.shapes.some(shape => shape.editable)
            ? html`<button
                @click=${() => {
                  this.editing = this.editing === 'label' ? false : 'label';
                  this.draft = undefined;
                  this.requestUpdate();
                }}
              >
                ${label('edit')}
              </button>`
            : nothing
        }
        ${
          writable && project.shapes.some(shape => shape.styleFields.length)
            ? html`<button
                @click=${() => {
                  this.editing = this.editing === 'style' ? false : 'style';
                  this.draft = undefined;
                  this.requestUpdate();
                }}
              >
                ${label('editProperties')}
              </button>`
            : nothing
        }
        ${
          writable && project.shapes.some(shape => shape.geometryEditable)
            ? html`<button
                @click=${() => {
                  this.editing =
                    this.editing === 'geometry' ? false : 'geometry';
                  this.draft = undefined;
                  this.requestUpdate();
                }}
              >
                ${label('editGeometry')}
              </button>`
            : nothing
        }
        ${
          writable && live.count
            ? html`<button
                @click=${() => {
                  this.editing =
                    this.editing === 'linkedCell' ? false : 'linkedCell';
                  this.draft = undefined;
                  this.requestUpdate();
                }}
              >
                ${label('editLinked')}
              </button>`
            : nothing
        }
        ${!writable ? html`<small>${label('readonly')}</small>` : nothing}
      </div>
      ${renderGroupProjection(project)}
      ${live.count ? html`<small class="component-hint">${live.unavailable ? label('fallback') : label('liveReadOnly')}</small>` : nothing}
      ${
        this.editing
          ? draft
            ? html`<form
                @submit=${(event: Event) => {
                  event.preventDefault();
                  void this.saveDraft().catch(console.error);
                }}
              >
                ${
                  draft.field === 'geometry'
                    ? html`<div class="component-geometry">
                          ${geometryFields.map(
                            ({ key, name, min, max }) => html` <label
                              >${label(name)}
                              <input
                                type="number"
                                aria-label=${label(name)}
                                .value=${draft.value[key]}
                                required
                                min=${min}
                                max=${max}
                                step="any"
                                ?disabled=${this.pending}
                                @input=${(event: Event) => {
                                  draft.value[key] = (
                                    event.currentTarget as HTMLInputElement
                                  ).value;
                                }}
                              />
                            </label>`
                          )}
                        </div>
                        <small class="component-hint"
                          >${label('geometryFit')}</small
                        >`
                    : draft.field === 'filled'
                      ? html`<select
                          aria-label=${label('filled')}
                          .value=${draft.value}
                          ?disabled=${this.pending}
                          @change=${(event: Event) => {
                            draft.value = (
                              event.currentTarget as HTMLSelectElement
                            ).value;
                          }}
                        >
                          <option value="true">${label('fillVisible')}</option>
                          <option value="false">${label('fillHidden')}</option>
                        </select>`
                      : draft.field === 'strokeWidth'
                        ? html`<input
                            type="number"
                            aria-label=${label('strokeWidth')}
                            min="1"
                            max="16"
                            step="any"
                            required
                            .value=${draft.value}
                            ?disabled=${this.pending}
                            @input=${(event: Event) => {
                              draft.value = (
                                event.currentTarget as HTMLInputElement
                              ).value;
                            }}
                          />`
                        : draft.field === 'label' ||
                            draft.field === 'linkedCell'
                          ? html`<input
                              aria-label=${label(draft.field === 'linkedCell' ? 'linkedCellValue' : 'edit')}
                              maxlength="512"
                              .value=${draft.value}
                              ?disabled=${this.pending}
                              @input=${(event: Event) => {
                                draft.value = (
                                  event.currentTarget as HTMLInputElement
                                ).value;
                              }}
                            />`
                          : html`<input
                              aria-label=${label(draft.field)}
                              maxlength="7"
                              pattern="#[0-9a-fA-F]{6}"
                              required
                              placeholder="#RRGGBB"
                              .value=${draft.value}
                              ?disabled=${this.pending}
                              @input=${(event: Event) => {
                                draft.value = (
                                  event.currentTarget as HTMLInputElement
                                ).value;
                              }}
                            />`
                }
                <div class="component-toolbar">
                  <button type="submit" ?disabled=${this.pending}>
                    ${label('save')}
                  </button>
                  <button
                    type="button"
                    @click=${() => {
                      this.draft = undefined;
                      this.requestUpdate();
                    }}
                  >
                    ${label('cancel')}
                  </button>
                </div>
              </form>`
            : this.editing === 'label'
              ? html`${project.shapes
                  .filter(shape => shape.editable)
                  .map(
                    (shape, index) => html`<button
                      class="component-choice"
                      @click=${() => this.editLabel(source, access, shape.id)}
                    >
                      ${shape.label || label('edit') + ' ' + (index + 1)}
                    </button>`
                  )}`
              : this.editing === 'linkedCell'
                ? html`${collectGroupBindings(access.store, members).refs.map(
                    ref => {
                      const name =
                        project.shapes.find(
                          member => member.id === ref.member.id
                        )?.label ||
                        project.connectors.find(
                          member => member.id === ref.member.id
                        )?.label ||
                        label('shape');
                      const field =
                        ref.field === 'label'
                          ? label('edit')
                          : label(
                              ref.field === 'stroke' ? 'strokeColor' : ref.field
                            );
                      const canEdit = !!this.captureLinked(
                        source,
                        access,
                        ref.key
                      );
                      return html`<button
                        class="component-choice"
                        ?disabled=${!canEdit}
                        @click=${() => this.editLinked(source, access, ref.key, ref.member.id)}
                      >
                        ${name} · ${field}
                      </button>`;
                    }
                  )}`
                : this.editing === 'geometry'
                  ? html`${project.shapes
                      .filter(shape => shape.geometryEditable)
                      .map(
                        (shape, index) => html`<button
                          class="component-choice"
                          @click=${() => this.editGeometry(source, access, shape.id)}
                        >
                          ${shape.label || label('shape') + ' ' + (index + 1)}
                        </button>`
                      )}`
                  : html`${project.shapes.flatMap((shape, index) =>
                      shape.styleFields.map(
                        field => html`<button
                          class="component-choice"
                          @click=${() => this.editStyle(source, access, shape.id, field)}
                        >
                          ${shape.label || label('shape') + ' ' + (index + 1)} ·
                          ${label(field)}
                        </button>`
                      )
                    )}`
          : nothing
      }`;
  }

  override renderBlock() {
    const ref = this.model.props.source;
    const source = validComponentSource(ref, this.store.workspace.id)
      ? ref
      : undefined;
    const services = this.services;
    const editable = this.editable();
    if (!editable && this.choosing) {
      this.choosing = false;
      this.candidate = undefined;
      this.draft = undefined;
    }
    const picking = editable && (!source || this.choosing);
    if (picking && !source) this.choosing = true;
    const requested = picking ? this.candidate : source?.docId;
    this.observe(services ? requested : undefined);
    if (!picking) this.stopPages();
    return html`<section class="group-instance">
      <header class="component-toolbar">
        <strong>${label('heading')}</strong>
        ${
          this.editable() && source
            ? picking
              ? html`<button
                  @click=${() => {
                    this.choosing = false;
                    this.candidate = undefined;
                    this.requestUpdate();
                  }}
                >
                  ${label('cancel')}
                </button>`
              : html`<button @click=${() => this.choose()}>
                  ${label('change')}
                </button>`
            : nothing
        }
      </header>
      <div
        class="group-body"
        @pointerdown=${(event: PointerEvent) => {
          if (
            event
              .composedPath()
              .some(
                target =>
                  target instanceof HTMLElement &&
                  target.matches('button, input, select, form')
              )
          )
            stop(event);
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (
            event
              .composedPath()
              .some(
                target =>
                  target instanceof HTMLElement &&
                  target.matches('button,input,select,form')
              )
          )
            stop(event);
        }}
      >
        ${
          services
            ? picking
              ? this.picker(services)
              : source
                ? this.linked(source)
                : html`<p role="status">${label('missing')}</p>`
            : html`<p role="status">${label('missing')}</p>`
        }
        ${this.error ? html`<p role="alert" class="component-error">${label('error')}</p>` : nothing}
      </div>
    </section>`;
  }
}

class EdgelessComponentInstanceBlock extends toGfxBlockComponent(
  ComponentInstanceBlock
) {}

const interaction = GfxViewInteractionExtension(componentInstanceFlavour, {
  resizeConstraint: { minWidth: 260, minHeight: 180, lockRatio: false },
  handleRotate: () => ({
    beforeRotate(context) {
      context.set({ rotatable: false });
    },
  }),
});

const canvasTool = QuickToolExtension(
  'affine-component-instance',
  ({ block }) => {
    const icon = LinkBlockIcon();
    const services = block.std.getOptional(linkedConfig.identifier);
    const insert = async () => {
      const { store, std } = block;
      const current = () =>
        !store.readonly && block.isConnected && !!store.root;
      if (
        !services ||
        !(await authorizeSourceEdit(services, [store.id], current))
      )
        return;
      const { viewport, surface, selection } = std.get(GfxControllerIdentifier);
      if (!surface || !current()) return;
      const bounds = new Bound(
        viewport.centerX - 240,
        viewport.centerY - 160,
        480,
        320
      );
      store.captureSync();
      const id = std
        .get(EdgelessCRUDIdentifier)
        .addBlock(
          componentInstanceFlavour,
          { xywh: bounds.serialize(), source: null },
          surface.id
        );
      store.captureSync();
      if (id) selection.set({ elements: [id], editing: false });
    };
    const activate = () => {
      void insert().catch(console.error);
    };
    return {
      enable: !block.store.readonly && !!services,
      priority: 9,
      content: html`<edgeless-tool-icon-button
        tabindex="0"
        aria-label=${label('insert')}
        .tooltip=${label('insert')}
        .iconContainerPadding=${6}
        @click=${activate}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate();
          }
        }}
        >${icon}</edgeless-tool-icon-button
      >`,
      menu: menu.action({
        name: label('insert'),
        prefix: icon,
        select: activate,
      }),
    };
  }
);

export class ComponentInstanceViewExtension extends ViewExtensionProvider {
  override name = 'affine-component-instance-view';

  override effect() {
    super.effect();
    customElements.define(
      'affine-component-instance',
      EdgelessComponentInstanceBlock
    );
  }

  override setup(context: ViewExtensionContext) {
    super.setup(context);
    context.register([
      FlavourExtension(componentInstanceFlavour),
      BlockViewExtension(
        componentInstanceFlavour,
        () => literal`affine-component-instance`
      ),
    ]);
    if (this.isEdgeless(context.scope))
      context.register([interaction, canvasTool]);
  }
}
