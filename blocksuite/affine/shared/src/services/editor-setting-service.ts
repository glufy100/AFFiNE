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
// Only presentation labels are injected by an embedding application. Stable
// tool option values, persisted model IDs and the MCP catalog are independent
// of locale. Standalone BlockSuite keeps its own English fallback.
const diagramLabels = {
  penType: 'Pen type',
  pen: 'Pen',
  pencil: 'Pencil',
  fountain: 'Fountain pen',
  marker: 'Marker',
  eraserPartial: 'Eraser (hold Shift for partial strokes)',
  shapeLibrary: 'Diagram shape library',
  shapeLibraryPlaceholder: 'Diagram library…',
  'category-network': 'Network',
  'category-architecture': 'Architecture',
  'category-flowchart': 'Flowchart',
  'preset-router': 'Router',
  'preset-switch': 'Switch',
  'preset-firewall': 'Firewall',
  'preset-server': 'Server',
  'preset-storage': 'NAS / storage',
  'preset-cloud': 'Cloud / Internet',
  'preset-vm': 'Virtual machine',
  'preset-container': 'Container',
  'preset-database': 'Database',
  'preset-process': 'Process',
  'preset-decision': 'Decision',
  'preset-terminal': 'Start / End',
  cornerRadius: 'Corner radius',
  bridgeCrossings: 'Bridge crossings',
  dottedLine: 'Dotted line',
  resetRoute: 'Reset manual route',
  moveConnectorSegment: 'Move connector segment',
};
export type DiagramLabelKey = keyof typeof diagramLabels;

export function diagramLabel(std: BlockStdScope, key: DiagramLabelKey) {
  return (
    std.getOptional(EditorSettingProvider)?.diagramLabel?.(key) ??
    diagramLabels[key]
  );
}

export function diagramPresetLabel(
  std: BlockStdScope,
  preset: { id: string; label: string }
) {
  const key = `preset-${preset.id}`;
  if (Object.hasOwn(diagramLabels, key))
    return diagramLabel(std, key as DiagramLabelKey);
  return preset.label;
}

const presentationLabels = {
  previous: 'Previous slide',
  next: 'Next slide',
  recenter: 'Recenter current slide',
  jump: 'Jump to slide',
  stop: 'Stop presentation',
  fullscreen: 'Enter full screen',
  exitFullscreen: 'Exit full screen',
  settings: 'Presentation settings',
  transition: 'Slide transition',
  instant: 'Instant',
  fade: 'Fade',
};
export type PresentationLabelKey = keyof typeof presentationLabels;

export function presentationLabel(
  std: BlockStdScope,
  key: PresentationLabelKey
) {
  return (
    std.getOptional(EditorSettingProvider)?.presentationLabel?.(key) ??
    presentationLabels[key]
  );
}

export interface EditorSettingService {
  presentationLabel?: (key: PresentationLabelKey) => string;
  diagramLabel?: (key: DiagramLabelKey) => string;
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
