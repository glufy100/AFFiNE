import type { BlockStdScope } from '@blocksuite/std';
import { describe, expect, it, vi } from 'vitest';

import {
  diagramLabel,
  diagramPresetLabel,
  EditorSettingProvider,
  placementLabel,
} from '../../services/editor-setting-service.js';

function scope(service?: object) {
  return {
    getOptional: vi.fn(identifier => {
      expect(identifier).toBe(EditorSettingProvider);
      return service;
    }),
  } as unknown as BlockStdScope;
}

describe('diagram tool labels', () => {
  it('uses the standalone English fallback and preserves custom preset labels', () => {
    const std = scope();
    expect(diagramLabel(std, 'penType')).toBe('Pen type');
    expect(diagramLabel(std, 'marker')).toBe('Marker');
    expect(diagramLabel(std, 'cornerRadius')).toBe('Corner radius');
    expect(diagramPresetLabel(std, { id: 'router', label: 'Router' })).toBe(
      'Router'
    );
    expect(diagramPresetLabel(std, { id: 'custom', label: 'Own label' })).toBe(
      'Own label'
    );
    expect(placementLabel(std, 'grid')).toBe('Grid and snapping');
  });

  it('uses the host translation without modifying identifiers or preset data', () => {
    const preset = { id: 'router', label: 'Router' };
    const translate = vi.fn(key =>
      key === 'preset-router' ? 'Routeur' : 'Type de stylo'
    );
    const std = scope({ diagramLabel: translate });
    expect(diagramLabel(std, 'penType')).toBe('Type de stylo');
    expect(diagramPresetLabel(std, preset)).toBe('Routeur');
    expect(translate).toHaveBeenLastCalledWith('preset-router');
    expect(preset).toEqual({ id: 'router', label: 'Router' });
  });
});
