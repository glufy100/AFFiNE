import {
  canvasBindingStorageKey,
  connectorStyleBindingKey,
  type SurfaceElementModelMap,
} from '@blocksuite/affine-model';
import {
  EditPropsStore,
  NotificationProvider,
} from '@blocksuite/affine-shared/services';
import { type Container, createIdentifier } from '@blocksuite/global/di';
import { type BlockStdScope, StdIdentifier } from '@blocksuite/std';
import { GfxControllerIdentifier, type GfxModel } from '@blocksuite/std/gfx';
import { type BlockModel, Extension } from '@blocksuite/store';

import type { SurfaceBlockModel } from '../surface-model';
import { getLastPropsKey } from '../utils/get-last-props-key';
import { isNoteBlock } from './query';

export const EdgelessCRUDIdentifier = createIdentifier<EdgelessCRUDExtension>(
  'AffineEdgelessCrudService'
);

export class EdgelessCRUDExtension extends Extension {
  constructor(readonly std: BlockStdScope) {
    super();
  }

  static override setup(di: Container) {
    di.add(this, [StdIdentifier]);
    di.addImpl(EdgelessCRUDIdentifier, provider => provider.get(this));
  }

  private get _gfx() {
    return this.std.get(GfxControllerIdentifier);
  }

  private get _surface() {
    return this._gfx.surface as SurfaceBlockModel | null;
  }

  canDeleteElements(elements: GfxModel[]) {
    const surface = this._surface;
    if (!surface) return false;
    const reason = surface.checkDeletion(elements.map(element => element.id));
    if (reason) {
      this.std.getOptional(NotificationProvider)?.toast(reason);
      return false;
    }
    return true;
  }

  // Batch preflight before any write, including nested group descendants
  // and connectors incident on any selected or nested element.
  deleteElements = (elements: GfxModel[]) => {
    const surface = this._surface;
    if (!surface) return false;
    const ids = surface.deletionClosure(elements.map(element => element.id));
    if (!this.canDeleteElements(elements)) return false;
    const gfx = this._gfx;
    this.std.store.transact(() => {
      for (const id of ids) {
        const element = this.getElementById(id);
        if (!element) continue;
        if (isNoteBlock(element)) {
          const children = gfx.doc.root?.children ?? [];
          if (children.length > 1) gfx.doc.deleteBlock(element);
        } else {
          gfx.deleteElement(id);
        }
      }
    });
    return true;
  };

  addBlock = (
    flavour: string,
    props: Record<string, unknown>,
    parentId?: string | BlockModel,
    parentIndex?: number
  ) => {
    const gfx = this.std.get(GfxControllerIdentifier);
    const key = getLastPropsKey(flavour, props);
    if (key) {
      props = this.std.get(EditPropsStore).applyLastProps(key, props);
    }

    const nProps = {
      ...props,
      index: gfx.layer.generateIndex(),
    };

    return this.std.store.addBlock(
      flavour as never,
      nProps,
      parentId,
      parentIndex
    );
  };

  addElement = <T extends Record<string, unknown>>(type: string, props: T) => {
    const surface = this._surface;
    if (!surface) {
      console.error('surface is not initialized');
      return;
    }

    const gfx = this.std.get(GfxControllerIdentifier);
    const key = getLastPropsKey(type, props);
    if (key) {
      props = this.std.get(EditPropsStore).applyLastProps(key, props) as T;
    }

    const nProps = {
      ...props,
      type,
      index: props.index ?? gfx.layer.generateIndex(),
    };

    return surface.addElement(nProps);
  };

  updateElement = (id: string, props: Record<string, unknown>) => {
    const surface = this._surface;
    if (!surface) {
      console.error('surface is not initialized');
      return;
    }

    const element = this._surface.getElementById(id);
    if (element) {
      if (this.std.store.spaceDoc.share.has(canvasBindingStorageKey)) {
        const map = this.std.store.spaceDoc.getMap(canvasBindingStorageKey);
        if (
          element.type === 'connector' &&
          (['strokeWidth', 'stroke'] as const).some(
            field =>
              field in props && map.has(connectorStyleBindingKey(id, field))
          )
        )
          return;
      }
      const key = getLastPropsKey(element.type, {
        ...element.yMap.toJSON(),
        ...props,
      });
      key && this.std.get(EditPropsStore).recordLastProps(key, props);
      this._surface.updateElement(id, props);
      return;
    }

    const block = this.std.store.getModelById(id);
    if (block) {
      const key = getLastPropsKey(block.flavour, {
        ...block.yBlock.toJSON(),
        ...props,
      });
      key && this.std.get(EditPropsStore).recordLastProps(key, props);
      this.std.store.updateBlock(block, props);
    }
  };

  getElementById(id: string): GfxModel | null {
    const surface = this._surface;
    if (!surface) {
      return null;
    }
    const el = surface.getElementById(id) ?? this.std.store.getModelById(id);
    return el as GfxModel | null;
  }

  getElementsByType<K extends keyof SurfaceElementModelMap>(
    type: K
  ): SurfaceElementModelMap[K][] {
    if (!this._surface) {
      return [];
    }
    return this._surface.getElementsByType(type);
  }

  removeElement(id: string | GfxModel) {
    const element = typeof id === 'string' ? this.getElementById(id) : id;
    return element ? this.deleteElements([element]) : false;
  }
}
