import { createIdentifier } from '@blocksuite/global/di';
import type { DeepPartial } from '@blocksuite/global/utils';
import type { BlockStdScope } from '@blocksuite/std';
import type { ExtensionType } from '@blocksuite/store';
import type { Signal } from '@preact/signals-core';
import { z } from 'zod';

import { NodePropsSchema } from '../utils/index.js';

export const GeneralSettingSchema = z
  .object({
    edgelessScrollZoom: z.boolean().default(false),
    edgelessDisableScheduleUpdate: z.boolean().default(false),
    docCanvasPreferView: z
      .enum(['affine:embed-linked-doc', 'affine:embed-synced-doc'])
      .default('affine:embed-synced-doc'),
  })
  .merge(NodePropsSchema);

export type EditorSetting = z.infer<typeof GeneralSettingSchema>;

const placementLabels = {
  grid: 'Grid and snapping',
  style: 'Background',
  auto: 'Adaptive dots',
  none: 'None',
  dots: 'Dots',
  lines: 'Lines',
  step: 'Spacing (px)',
  snapGrid: 'Snap to grid',
  objects: 'Object edges and centers',
  guides: 'Guides and equal spacing',
  guideX: 'Vertical guide (X)',
  guideY: 'Horizontal guide (Y)',
  position: 'Position and size',
  w: 'Width',
  h: 'Height',
  rotation: 'Rotation (\u00b0)',
  lock: 'Lock proportions',
};
type PlacementKey = keyof typeof placementLabels;
export function placementLabel(std: BlockStdScope, key: PlacementKey) {
  return (
    std.getOptional(EditorSettingProvider)?.placementLabel?.(key) ??
    placementLabels[key]
  );
}
export interface EditorSettingService {
  placementLabel?: (key: PlacementKey) => string;
  setting$: Signal<DeepPartial<EditorSetting>>;
  set?: (
    key: keyof EditorSetting,
    value: EditorSetting[keyof EditorSetting]
  ) => void;
}

export const EditorSettingProvider = createIdentifier<EditorSettingService>(
  'AffineEditorSettingProvider'
);

export function EditorSettingExtension(
  service: EditorSettingService
): ExtensionType {
  return {
    setup: di => {
      di.override(EditorSettingProvider, () => service);
    },
  };
}
