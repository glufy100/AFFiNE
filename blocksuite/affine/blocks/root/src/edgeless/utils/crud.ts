import type { GfxModel } from '@blocksuite/std/gfx';

import type { EdgelessRootBlockComponent } from '../index.js';

/** @deprecated Use EdgelessCRUDIdentifier instead. */
export function deleteElements(
  edgeless: EdgelessRootBlockComponent,
  elements: GfxModel[]
) {
  return edgeless.service.crud.deleteElements(elements);
}
