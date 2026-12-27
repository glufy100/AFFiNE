import { ShapeType } from './shape.js';

export type ShapePreset = {
  id: string;
  category: 'network' | 'flowchart' | 'architecture';
  label: string;
  glyph: string;
  shape: ShapeType;
  fill: string;
  stroke: string;
  radius: number;
};

// Original styles using native, editable primitives; no external icon assets.
export const SHAPE_PRESETS: readonly ShapePreset[] = [
  {
    id: 'router',
    category: 'network',
    label: 'Router',
    glyph: '↔',
    shape: ShapeType.Ellipse,
    fill: '#DBEAFE',
    stroke: '#2563EB',
    radius: 0,
  },
  {
    id: 'switch',
    category: 'network',
    label: 'Switch',
    glyph: '⇄',
    shape: ShapeType.Rect,
    fill: '#DCFCE7',
    stroke: '#15803D',
    radius: 0.1,
  },
  {
    id: 'firewall',
    category: 'network',
    label: 'Firewall',
    glyph: '◆',
    shape: ShapeType.Diamond,
    fill: '#FEE2E2',
    stroke: '#B91C1C',
    radius: 0,
  },
  {
    id: 'server',
    category: 'network',
    label: 'Server',
    glyph: '▤',
    shape: ShapeType.Rect,
    fill: '#E0E7FF',
    stroke: '#4338CA',
    radius: 0.1,
  },
  {
    id: 'storage',
    category: 'network',
    label: 'NAS / storage',
    glyph: '▰',
    shape: ShapeType.Rect,
    fill: '#F3E8FF',
    stroke: '#7E22CE',
    radius: 0.1,
  },
  {
    id: 'cloud',
    category: 'architecture',
    label: 'Cloud / Internet',
    glyph: '☁',
    shape: ShapeType.Ellipse,
    fill: '#E0F2FE',
    stroke: '#0369A1',
    radius: 0,
  },
  {
    id: 'vm',
    category: 'architecture',
    label: 'Virtual machine',
    glyph: '▣',
    shape: ShapeType.Rect,
    fill: '#F1F5F9',
    stroke: '#475569',
    radius: 0.1,
  },
  {
    id: 'container',
    category: 'architecture',
    label: 'Container',
    glyph: '□',
    shape: ShapeType.Rect,
    fill: '#CCFBF1',
    stroke: '#0F766E',
    radius: 0.1,
  },
  {
    id: 'database',
    category: 'architecture',
    label: 'Database',
    glyph: '▱',
    shape: ShapeType.Ellipse,
    fill: '#FEF3C7',
    stroke: '#A16207',
    radius: 0,
  },
  {
    id: 'process',
    category: 'flowchart',
    label: 'Process',
    glyph: '',
    shape: ShapeType.Rect,
    fill: '#DBEAFE',
    stroke: '#1D4ED8',
    radius: 0,
  },
  {
    id: 'decision',
    category: 'flowchart',
    label: 'Decision',
    glyph: '?',
    shape: ShapeType.Diamond,
    fill: '#FEF3C7',
    stroke: '#B45309',
    radius: 0,
  },
  {
    id: 'terminal',
    category: 'flowchart',
    label: 'Start / End',
    glyph: '',
    shape: ShapeType.Rect,
    fill: '#DCFCE7',
    stroke: '#166534',
    radius: 0.5,
  },
];
export function findShapePreset(id: string) {
  return SHAPE_PRESETS.find(p => p.id === id);
}
