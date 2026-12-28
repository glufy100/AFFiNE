import {
  spreadsheetKey,
  spreadsheetMap,
} from '@affine/core/modules/doc/spreadsheet-storage';
import {
  canvasStyleBindingKey,
  type CanvasStyleField,
  parseCanvasStyleValue,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';
import { Subscription } from 'rxjs';

import {
  canvasLabelBindingKey,
  parseLabelBinding,
  parseStyleBindingValue,
  type ShapeLabelBinding,
} from '../../components/spreadsheet/live-values';
import {
  coordinates,
  sheetCalculator,
  type SheetMap,
} from '../../components/spreadsheet/model';
import {
  cellAt,
  contains,
  region,
} from '../../components/spreadsheet/sheet-layout';
import {
  type Access,
  observeSource,
  type SourceServices,
} from '../linked-data/source';

export type GroupBindingMember = {
  id: string;
  kind: 'shape' | 'connector';
};
export type GroupCellReference = ShapeLabelBinding & {
  member: GroupBindingMember;
  raw: string;
  key: string;
  field: CanvasStyleField | 'label';
};

const styleFields = {
  shape: ['fillColor', 'strokeColor', 'strokeWidth'],
  connector: ['stroke', 'strokeWidth'],
} as const;

export function collectGroupBindings(
  store: Store,
  members: readonly GroupBindingMember[]
) {
  const refs: GroupCellReference[] = [];
  let unavailable = 0;
  if (!store.spaceDoc.share.has(spreadsheetKey)) return { refs, unavailable };
  const map = spreadsheetMap(store.spaceDoc);
  const sources = new Set<string>();
  for (const { id, kind } of members) {
    for (const field of ['label', ...styleFields[kind]] as const) {
      const key =
        field === 'label'
          ? canvasLabelBindingKey(kind, id)
          : canvasStyleBindingKey(kind, id, field);
      if (!map.has(key)) continue;
      const raw = map.get(key);
      const binding =
        typeof raw === 'string' && raw.length <= 4096
          ? field === 'label'
            ? parseLabelBinding(raw)
            : parseStyleBindingValue(raw, id, field)
          : undefined;
      if (
        typeof raw !== 'string' ||
        !binding ||
        binding.sourceDocId.length > 256 ||
        !coordinates(binding.cell) ||
        refs.length >= 100 ||
        (!sources.has(binding.sourceDocId) && sources.size >= 32)
      ) {
        unavailable++;
        continue;
      }
      sources.add(binding.sourceDocId);
      refs.push({ ...binding, key, field, raw, member: { id, kind } });
    }
  }
  return { refs, unavailable };
}

// Read raw canonical sheet values; a linked range's underlying cells are not
// its displayed values. Reject even malformed reference metadata. Never use
// another editor's projection cache, or traverse further documents.
export function createGroupCellReader(map: SheetMap) {
  const linked: NonNullable<ReturnType<typeof region>>[] = [];
  const merged: NonNullable<ReturnType<typeof region>>[] = [];
  let invalid = map.size > 50000;
  if (!invalid) {
    for (const [key, value] of map) {
      if (key.startsWith('link:') || key.startsWith('merge:')) {
        const target = region(
          key.startsWith('link:')
            ? key.slice(5)
            : typeof value === 'string'
              ? value
              : ''
        );
        if (!target || linked.length + merged.length >= 256) {
          invalid = true;
          break;
        }
        (key.startsWith('link:') ? linked : merged).push(target);
      }
    }
  }
  const blocked = (cell: string) => {
    const p = coordinates(cell);
    return (
      !p ||
      linked.some(target => contains(target, p)) ||
      merged.some(target => contains(target, p) && cellAt(target.a) !== cell)
    );
  };
  // Local formulas are allowed only without any external linked or merged range.
  // Bound the raw size of every formula and dependency, and allow at most
  // 16 distinct formula reads per sheet per render in addition to the engine
  // limits on depth and evaluation work.
  let formulaReads = 0;
  const formulaCache = new Map<string, string | undefined>();
  const calc = sheetCalculator(
    cell => {
      const raw = map.get(cell);
      if (raw !== undefined && (typeof raw !== 'string' || raw.length > 8192))
        throw new Error('Unavailable component cell');
      return raw;
    },
    () => map.keys(),
    'raw',
    blocked
  );
  return (cell: string): string | undefined => {
    if (invalid || blocked(cell)) return;
    const raw = map.get(cell);
    if (raw === undefined) return '';
    if (typeof raw !== 'string' || raw.length > 8192) return;
    if (!raw.startsWith('=')) {
      return calc(cell);
    }
    if (linked.length || merged.length || map.size > 10000) return;
    if (formulaCache.has(cell)) return formulaCache.get(cell);
    if (++formulaReads > 16) return;
    const value = calc(cell);
    const result = /^(#CYCLE!|#DIV\/0!|#FORMULE!|#RÉF!|#VALEUR!)$/.test(value)
      ? undefined
      : value;
    formulaCache.set(cell, result);
    return result;
  };
}

type Lease = {
  access: Access;
  subscription: Subscription;
  unwatch?: () => void;
};

export type GroupLiveOverlay = {
  values: ReadonlyMap<string, string | number>;
  unavailable: number;
  count: number;
};

export class GroupLiveSources {
  private readonly leases = new Map<string, Lease>();
  private scope?: { store: Store; groupId: string; services: SourceServices };

  constructor(private readonly refresh: () => void) {}

  private release(id: string, lease: Lease) {
    this.leases.delete(id);
    lease.unwatch?.();
    lease.subscription.unsubscribe();
  }

  close() {
    for (const [id, lease] of this.leases) this.release(id, lease);
    this.scope = undefined;
  }

  editableSheet(id: string) {
    const scope = this.scope;
    if (!scope) return;
    const { services, store } = scope;
    const lease = this.leases.get(id);
    const access = lease?.access;
    const source =
      id === store.id
        ? store
        : access?.status === 'ready' && access.editable
          ? access.store
          : undefined;
    if (
      !source ||
      source.readonly ||
      source.id !== id ||
      source.workspace.id !== store.workspace.id
    )
      return;
    const current = () =>
      this.scope === scope &&
      !source.readonly &&
      services.docs.list.nonTrashDocsIds$.value.includes(id) &&
      services.guard.can$('Doc_Read', id).value === true &&
      services.guard.can$('Doc_Update', id).value === true &&
      (id === store.id ||
        (this.leases.get(id) === lease &&
          lease?.access.status === 'ready' &&
          lease.access.editable &&
          lease.access.store === source));
    if (!current()) return;
    return { source, current };
  }

  private load(services: SourceServices, id: string) {
    const lease: Lease = {
      access: { status: 'loading' },
      subscription: new Subscription(),
    };
    this.leases.set(id, lease);
    const receive = (access: Access) => {
      if (this.leases.get(id) !== lease) return;
      lease.unwatch?.();
      lease.unwatch = undefined;
      lease.access = access;
      if (access.status === 'ready') {
        const doc = access.store.spaceDoc;
        doc.on('afterTransaction', this.refresh);
        lease.unwatch = () => doc.off('afterTransaction', this.refresh);
      }
      this.refresh();
    };
    lease.subscription.add(
      observeSource(services, id).subscribe({
        next: receive,
        error: () => receive({ status: 'unavailable' }),
      })
    );
  }

  project(
    store: Store,
    groupId: string,
    members: readonly GroupBindingMember[],
    services: SourceServices
  ): GroupLiveOverlay {
    if (
      this.scope?.store !== store ||
      this.scope.groupId !== groupId ||
      this.scope.services !== services
    ) {
      this.close();
      this.scope = { store, groupId, services };
    }
    if (
      !services.docs.list.nonTrashDocsIds$.value.includes(store.id) ||
      services.guard.can$('Doc_Read', store.id).value !== true
    ) {
      this.close();
      return { values: new Map(), unavailable: 0, count: 0 };
    }
    const { refs, unavailable } = collectGroupBindings(store, members);
    const ids = new Set(
      refs.map(ref => ref.sourceDocId).filter(id => id !== store.id)
    );
    for (const [id, lease] of this.leases)
      if (!ids.has(id)) this.release(id, lease);
    for (const id of ids) if (!this.leases.has(id)) this.load(services, id);
    const readers = new Map<string, ReturnType<typeof createGroupCellReader>>();
    const values = new Map<string, string | number>();
    const read = (id: string) => {
      if (
        !services.docs.list.nonTrashDocsIds$.value.includes(id) ||
        services.guard.can$('Doc_Read', id).value !== true
      )
        return;
      const access = this.leases.get(id)?.access;
      const source =
        id === store.id
          ? store
          : access?.status === 'ready'
            ? access.store
            : undefined;
      if (
        !source ||
        source.id !== id ||
        source.workspace.id !== store.workspace.id ||
        !source.spaceDoc.share.has(spreadsheetKey)
      )
        return;
      let reader = readers.get(id);
      if (!reader) {
        reader = createGroupCellReader(spreadsheetMap(source.spaceDoc));
        readers.set(id, reader);
      }
      return reader;
    };
    for (const ref of refs) {
      const value = read(ref.sourceDocId)?.(ref.cell);
      if (value === undefined) continue;
      const projected =
        ref.field === 'label'
          ? ((ref.prefix ?? '') + (value || '—') + (ref.suffix ?? '')).slice(
              0,
              512
            )
          : parseCanvasStyleValue(ref.field, value);
      if (projected !== undefined) values.set(ref.key, projected);
    }
    return {
      values,
      count: refs.length + unavailable,
      unavailable: refs.length + unavailable - values.size,
    };
  }
}
