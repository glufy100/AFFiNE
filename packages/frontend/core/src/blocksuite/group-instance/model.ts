import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import {
  type StoreExtensionContext,
  StoreExtensionProvider,
} from '@blocksuite/affine/ext-loader';
import { Bound } from '@blocksuite/affine/global/gfx';
import {
  type GfxCommonBlockProps,
  GfxCompatible,
} from '@blocksuite/affine/std/gfx';
import {
  BlockModel,
  BlockSchemaExtension,
  defineBlockSchema,
  type Store,
} from '@blocksuite/affine/store';

export const componentInstanceFlavour = 'affine:component-instance';

export type ComponentSource = {
  workspaceId: string;
  docId: string;
  groupId: string;
};

export type ComponentBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type ComponentInstanceProps = Omit<GfxCommonBlockProps, 'scale'> & {
  source: ComponentSource | null;
};

export class ComponentInstanceModel extends GfxCompatible<ComponentInstanceProps>(
  BlockModel
) {}

export const ComponentInstanceSchema = defineBlockSchema({
  flavour: componentInstanceFlavour,
  props: (): ComponentInstanceProps => ({
    xywh: '[0,0,480,320]',
    index: 'a0',
    rotate: 0,
    lockedBySelf: false,
    source: null,
  }),
  metadata: {
    version: 1,
    role: 'content',
    parent: ['affine:surface'],
    children: [],
  },
  toModel: () => new ComponentInstanceModel(),
});

export class ComponentInstanceStoreExtension extends StoreExtensionProvider {
  override name = 'affine-component-instance-store';

  override setup(context: StoreExtensionContext) {
    super.setup(context);
    context.register(BlockSchemaExtension(ComponentInstanceSchema));
  }
}

export function validComponentSource(
  source: unknown,
  workspaceId: string
): source is ComponentSource {
  if (typeof source !== 'object' || source === null) return false;
  const ref = source as Partial<ComponentSource>;
  return (
    ref.workspaceId === workspaceId &&
    typeof ref.docId === 'string' &&
    !!ref.docId &&
    ref.docId.length <= 256 &&
    typeof ref.groupId === 'string' &&
    !!ref.groupId &&
    ref.groupId.length <= 256
  );
}

export function validInstanceBounds(bounds: ComponentBounds) {
  const { x, y, width, height } = bounds;
  return (
    [x, y, width, height].every(Number.isFinite) &&
    Math.abs(x) <= 1_000_000 &&
    Math.abs(y) <= 1_000_000 &&
    width >= 10 &&
    height >= 10 &&
    width <= 10_000 &&
    height <= 10_000
  );
}

/** Creation persists only a validated reference and local canvas geometry.
 * Caller must independently authorize source read/destination edit and inspect
 * the canonical group immediately before the call. */
export function insertGroupInstance(
  destination: Store,
  source: ComponentSource,
  bounds: ComponentBounds
) {
  const surface = getSurfaceBlock(destination);
  if (
    !surface ||
    destination.readonly ||
    !validComponentSource(source, destination.workspace.id) ||
    !validInstanceBounds(bounds)
  )
    return undefined;
  destination.captureSync();
  const id = destination.addBlock(
    componentInstanceFlavour,
    {
      // Never spread untrusted reference objects into persisted properties.
      source: {
        workspaceId: source.workspaceId,
        docId: source.docId,
        groupId: source.groupId,
      },
      xywh: new Bound(
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height
      ).serialize(),
    },
    surface.id
  );
  destination.captureSync();
  return id;
}
