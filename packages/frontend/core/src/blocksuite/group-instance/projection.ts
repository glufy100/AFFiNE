import { getSurfaceBlock } from '@blocksuite/affine/blocks/surface';
import { normalizeShapeBound } from '@blocksuite/affine/gfx/shape';
import { Bound } from '@blocksuite/affine/global/gfx';
import {
  canvasBindingStorageKey,
  canvasStyleBindingKey,
  ColorScheme,
  ConnectorElementModel,
  ConnectorMode,
  GroupElementModel,
  parseShapeStyleValue,
  ShapeElementModel,
  shapeStyleBindingKey,
  type ShapeStyleField,
  ShapeType,
  StrokeStyle,
} from '@blocksuite/affine/model';
import type { Store } from '@blocksuite/affine/store';

import { canvasLabelBindingKey } from '../../components/spreadsheet/live-values';
import type { GroupBindingMember, GroupLiveOverlay } from './live-bindings';
import type { ComponentBounds } from './model';

const maxMembers = 100;
const maxDepth = 12;
const maxLabelLength = 512;
const maxCoordinate = 1_000_000;
const maxExtent = 10_000;

type GroupMembers = {
  group: GroupElementModel;
  shapes: ShapeElementModel[];
  parents: Map<string, string[]>;
  connectors: { edge: ConnectorElementModel; points: Point[] }[];
  memberCount: number;
  bounds: ComponentBounds;
};

export type GroupInspection = {
  bounds: ComponentBounds;
  memberCount: number;
  shapeCount: number;
  connectorCount: number;
};

function safeCoordinate(n: number) {
  return Number.isFinite(n) && Math.abs(n) <= maxCoordinate;
}

type ShapeGeometry = Pick<ShapeElementModel, 'x' | 'y' | 'w' | 'h' | 'rotate'>;
type GeometryOverride = { memberId: string; bound: Bound };

function geometryOf(
  shape: ShapeElementModel,
  override?: GeometryOverride
): ShapeGeometry {
  return shape.id === override?.memberId
    ? {
        x: override.bound.x,
        y: override.bound.y,
        w: override.bound.w,
        h: override.bound.h,
        rotate: shape.rotate,
      }
    : shape;
}

function shapeBounds(shape: ShapeElementModel, geometry = geometryOf(shape)) {
  const { x, y, w, h, rotate } = geometry;
  if (
    ![x, y, rotate].every(safeCoordinate) ||
    ![w, h].every(n => Number.isFinite(n) && n >= 1 && n <= maxExtent) ||
    !Object.values(ShapeType).includes(shape.shapeType) ||
    (shape.text?.length ?? 0) > maxLabelLength
  )
    return undefined;
  const r = (rotate * Math.PI) / 180;
  const width = Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r));
  const height = Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r));
  return {
    x: x + (w - width) / 2,
    y: y + (h - height) / 2,
    width,
    height,
  };
}

type Point = [number, number];
function isPoint(point: unknown): point is Point {
  return (
    Array.isArray(point) &&
    point.length === 2 &&
    point.every(n => typeof n === 'number' && safeCoordinate(n))
  );
}

function relativePoint(shape: ShapeGeometry, anchor: unknown): Point {
  const [x, y] =
    isPoint(anchor) && anchor.every(n => n >= 0 && n <= 1)
      ? anchor
      : [0.5, 0.5];
  const dx = (x - 0.5) * shape.w;
  const dy = (y - 0.5) * shape.h;
  const a = (shape.rotate * Math.PI) / 180;
  return [
    shape.x + shape.w / 2 + dx * Math.cos(a) - dy * Math.sin(a),
    shape.y + shape.h / 2 + dx * Math.sin(a) + dy * Math.cos(a),
  ];
}

/** Compute a bounded deterministic route using only authored members/anchors.
 * A source canvas need not be mounted. No layout scan or local live projection
 * from another editor is read. Curved/automatic orthogonal paths are simplified
 * to their authored endpoint/waypoint polyline in this first preview. */
function edgePoints(
  edge: ConnectorElementModel,
  shapes: Map<string, ShapeElementModel>,
  override?: GeometryOverride
): Point[] | undefined {
  const a = edge.source.id && shapes.get(edge.source.id);
  const b = edge.target.id && shapes.get(edge.target.id);
  const points = edge.waypoints ?? [];
  if (
    !a ||
    !b ||
    !Array.isArray(points) ||
    points.length > 64 ||
    !points.every(isPoint) ||
    (edge.text?.length ?? 0) > maxLabelLength
  )
    return undefined;
  return [
    relativePoint(geometryOf(a, override), edge.source.position),
    ...points,
    relativePoint(geometryOf(b, override), edge.target.position),
  ];
}

/** Do not use descendantElements: a malformed cycle or external child can
 * recursively resolve arbitrary surface elements. This traversal is explicit,
 * bounded, and permits only native groups/shapes/internal connectors. */
function resolveGroup(
  store: Store,
  id: string,
  override?: GeometryOverride
): GroupMembers | undefined {
  const surface = getSurfaceBlock(store);
  const group = surface?.getElementById(id);
  if (!surface || !(group instanceof GroupElementModel)) return;
  const seen = new Set<string>([id]);
  const shapes = new Map<string, ShapeElementModel>();
  const parents = new Map<string, string[]>();
  const connectors: ConnectorElementModel[] = [];
  const bounds: ComponentBounds[] = [];
  const visit = (parent: GroupElementModel, ancestors: string[]): boolean => {
    if (ancestors.length > maxDepth || !parent.children) return false;
    for (const childId of parent.children.keys()) {
      if (seen.has(childId) || seen.size >= maxMembers + 1) return false;
      seen.add(childId);
      const child = surface.getElementById(childId);
      if (child instanceof GroupElementModel) {
        if (!visit(child, [...ancestors, childId])) return false;
      } else if (child instanceof ShapeElementModel) {
        const bound = shapeBounds(child, geometryOf(child, override));
        if (!bound) return false;
        shapes.set(childId, child);
        parents.set(childId, ancestors);
        bounds.push(bound);
      } else if (child instanceof ConnectorElementModel) {
        connectors.push(child);
        parents.set(childId, ancestors);
      } else {
        // Unsupported block children/instances are not recursively loaded.
        return false;
      }
    }
    return true;
  };
  if (!visit(group, [id]) || !shapes.size) return;
  const routed: GroupMembers['connectors'] = [];
  for (const edge of connectors) {
    const points = edgePoints(edge, shapes, override);
    if (!points) return;
    routed.push({ edge, points });
    for (const [x, y] of points) bounds.push({ x, y, width: 0, height: 0 });
  }
  const x = Math.min(...bounds.map(b => b.x)) - 8;
  const y = Math.min(...bounds.map(b => b.y)) - 8;
  const width = Math.max(...bounds.map(b => b.x + b.width)) + 8 - x;
  const height = Math.max(...bounds.map(b => b.y + b.height)) + 8 - y;
  if (
    ![x, y].every(safeCoordinate) ||
    ![width, height].every(n => Number.isFinite(n) && n >= 1 && n <= maxExtent)
  )
    return;
  return {
    group,
    shapes: [...shapes.values()],
    parents,
    connectors: routed,
    memberCount: seen.size - 1,
    bounds: { x, y, width, height },
  };
}

// Caller must hold freshly validated source read permission. No projected
// labels, neighboring elements, titles, or model references escape this API.
export function inspectGroup(
  store: Store,
  groupId: string
): GroupInspection | null {
  const resolved = resolveGroup(store, groupId);
  if (!resolved) return null;
  return {
    bounds: resolved.bounds,
    memberCount: resolved.memberCount,
    shapeCount: resolved.shapes.length,
    connectorCount: resolved.connectors.length,
  };
}

function staticColor(value: unknown, fallback: string, theme: ColorScheme) {
  if (typeof value === 'object' && value !== null) {
    const themed = value as Record<string, unknown>;
    value = themed[theme] ?? themed.normal;
  }
  if (typeof value === 'string' && /^--affine-[\w-]+$/.test(value))
    value = `var(${value})`;

  if (typeof value !== 'string') return fallback;
  return /^(#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})|transparent|var\(--affine-[\w-]+\))$/i.test(
    value
  )
    ? value
    : fallback;
}

function bounded(n: number, min: number, max: number, fallback: number) {
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function hasLabelBinding(store: Store, elementId: string) {
  if (!store.spaceDoc.share.has(canvasBindingStorageKey)) return false;
  const map = store.spaceDoc.getMap(canvasBindingStorageKey);
  // Malformed raw metadata must still suppress edit-through.
  return map.has('shape-label:' + elementId);
}

export type GroupShapeField = ShapeStyleField | 'filled';
const groupShapeFields: readonly GroupShapeField[] = [
  'fillColor',
  'filled',
  'strokeColor',
  'strokeWidth',
];

function canEditStyle(
  store: Store,
  shape: ShapeElementModel,
  field: GroupShapeField
) {
  if (shape.isLocked()) return false;
  if (!store.spaceDoc.share.has(canvasBindingStorageKey)) return true;
  // The fill toggle is the second half of a fillColor mutation and must not
  // bypass a bound fill even if the referenced source isn't currently loaded.
  const key = shapeStyleBindingKey(
    shape.id,
    field === 'filled' ? 'fillColor' : field
  );
  return !store.spaceDoc.getMap(canvasBindingStorageKey).has(key);
}

function fieldSnapshot(shape: ShapeElementModel, field: GroupShapeField) {
  // Exact authored state, not theme-resolved or projected value. Fill and
  // visibility are coupled so a delayed edit cannot clobber either change.
  return JSON.stringify(
    field === 'filled' || field === 'fillColor'
      ? [shape.fillColor, shape.filled]
      : shape[field]
  );
}

/** Capture a native property for editing from an instance. Caller authorizes
 * both pages after any asynchronous permission reload; this guard then checks
 * the same member, current property, lock and raw third-party binding before
 * performing a single canonical native write. No destination state changes. */
export function captureGroupShapeProperty(
  store: Store,
  groupId: string,
  memberId: string,
  field: GroupShapeField,
  theme = ColorScheme.Light
) {
  if (!groupShapeFields.includes(field)) return undefined;
  const shape = resolveGroup(store, groupId)?.shapes.find(
    member => member.id === memberId
  );
  const surface = getSurfaceBlock(store);
  if (
    !surface ||
    !shape ||
    store.readonly ||
    !canEditStyle(store, shape, field)
  )
    return undefined;
  const snapshot = fieldSnapshot(shape, field);
  const expected =
    field === 'filled' || field === 'strokeWidth'
      ? String(shape[field])
      : staticColor(shape[field], '', theme);
  return {
    expected,
    write: (next: string) => {
      const current = resolveGroup(store, groupId)?.shapes.find(
        member => member.id === memberId
      );
      if (
        store.readonly ||
        getSurfaceBlock(store) !== surface ||
        current !== shape ||
        !canEditStyle(store, current, field) ||
        fieldSnapshot(current, field) !== snapshot
      )
        return false;
      // Use the shared typed shape parser; no arbitrary SVG/CSS values.
      const value =
        field === 'filled'
          ? next === 'true'
            ? true
            : next === 'false'
              ? false
              : undefined
          : parseShapeStyleValue(field, next);
      if (value === undefined) return false;
      const props =
        field === 'fillColor'
          ? { fillColor: value, filled: true }
          : { [field]: value };
      // A color replacement can change a theme-aware object to a hex literal
      // intentionally. A fill choice also explicitly enables its visibility.
      store.captureSync();
      try {
        surface.updateElement(memberId, props);
      } catch {
        return false;
      } finally {
        store.captureSync();
      }
      return (
        current[field] === value &&
        (field !== 'fillColor' || current.filled === true)
      );
    },
  };
}

function plainLabel(shape: ShapeElementModel) {
  return (
    !!shape.text &&
    shape.text
      .toDelta()
      .every(
        (delta: { insert?: unknown; attributes?: Record<string, unknown> }) =>
          typeof delta.insert === 'string' &&
          !Object.keys(delta.attributes ?? {}).length
      )
  );
}

function geometryContext(
  store: Store,
  resolved: GroupMembers,
  shape: ShapeElementModel
) {
  const surface = getSurfaceBlock(store);
  const path = resolved.parents.get(shape.id);
  if (
    !surface ||
    !path ||
    !path.length ||
    resolved.group.group ||
    shape.isLocked() ||
    shape.hidden ||
    hasLabelBinding(store, shape.id) ||
    (shape.text && !plainLabel(shape))
  )
    return undefined;
  // The native group's bounds and attached connector endpoints can also
  // change. Explicitly reject connections outside this selected canonical
  // tree, and reject nested paths whose native grouping differs from the
  // authored tree. Don't change an external neighbor even indirectly.
  if (shape.group?.id !== path.at(-1)) return undefined;
  for (const [index, id] of path.entries()) {
    const parent = surface.getElementById(id);
    if (
      !(parent instanceof GroupElementModel) ||
      parent.hidden ||
      parent.group?.id !== path[index - 1]
    )
      return undefined;
  }
  const allowed = new Set(resolved.connectors.map(({ edge }) => edge));
  const incident = new Map<string, ConnectorElementModel>();
  for (const id of [shape.id, ...path]) {
    for (const edge of surface.getConnectors(id)) {
      if (
        !allowed.has(edge) ||
        edge.isLocked() ||
        edge.hidden ||
        ![
          ConnectorMode.Straight,
          ConnectorMode.Orthogonal,
          ConnectorMode.Curve,
        ].includes(edge.mode) ||
        [edge.source.position, edge.target.position].some(
          position =>
            position !== undefined &&
            (!isPoint(position) || position.some(n => n < 0 || n > 1))
        ) ||
        (edge.hasStoredLabel() &&
          (!Array.isArray(edge.labelXYWH) ||
            edge.labelXYWH.length !== 4 ||
            !edge.labelXYWH.every(safeCoordinate) ||
            !Number.isFinite(edge.labelOffset?.distance) ||
            edge.labelOffset.distance < 0 ||
            edge.labelOffset.distance > 1))
      )
        return undefined;
      incident.set(edge.id, edge);
    }
  }
  const { fontSize, fontFamily, fontStyle, fontWeight, padding } = shape;
  if (
    !Number.isFinite(fontSize) ||
    fontSize < 1 ||
    fontSize > 144 ||
    ![fontFamily, fontStyle, fontWeight].every(
      value => typeof value === 'string' && value.length <= 256
    ) ||
    !Array.isArray(padding) ||
    padding.length !== 2 ||
    !padding.every(
      value => Number.isFinite(value) && value >= 0 && value <= 1000
    )
  )
    return undefined;
  // In case dimensions acquire a binding in later schema versions, fail
  // closed on raw metadata rather than editing its fallback geometry.
  if (store.spaceDoc.share.has(canvasBindingStorageKey)) {
    const map = store.spaceDoc.getMap(canvasBindingStorageKey);
    if (
      ['x', 'y', 'xywh', 'width', 'height'].some(field =>
        map.has(`shape-style:${shape.id}:${field}`)
      )
    )
      return undefined;
  }
  return JSON.stringify([
    shape.xywh,
    shape.rotate,
    shape.text?.toString(),
    fontSize,
    fontFamily,
    fontStyle,
    fontWeight,
    padding,
    shape.maxWidth,
    shape.textResizing,
    path,
    [...incident.values()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(edge => [
        edge.id,
        edge.source,
        edge.target,
        edge.mode,
        edge.waypoints,
      ]),
  ]);
}

function safeGeometry(bounds: ComponentBounds) {
  const { x, y, width, height } = bounds;
  return (
    [x, y, x + width, y + height].every(safeCoordinate) &&
    [width, height].every(
      value => Number.isFinite(value) && value >= 10 && value <= maxExtent
    )
  );
}

/** Geometry uses the same native text-size normalization as the canvas
 * resize handler. A speculative projection is checked before a real source
 * write, without changing any Yjs state or projected labels. The native
 * surface connector watcher recalculates eligible attached edges. */
export function captureGroupGeometry(
  store: Store,
  groupId: string,
  memberId: string
) {
  const resolved = resolveGroup(store, groupId);
  const shape = resolved?.shapes.find(member => member.id === memberId);
  const surface = getSurfaceBlock(store);
  if (!resolved || !shape || !surface || store.readonly) return undefined;
  const snapshot = geometryContext(store, resolved, shape);
  if (!snapshot) return undefined;
  const text = shape.text;
  const expected: ComponentBounds = {
    x: shape.x,
    y: shape.y,
    width: shape.w,
    height: shape.h,
  };
  return {
    expected,
    write: (next: ComponentBounds) => {
      const current = resolveGroup(store, groupId);
      if (
        store.readonly ||
        getSurfaceBlock(store) !== surface ||
        !current ||
        current.group !== resolved.group ||
        current.shapes.find(member => member.id === memberId) !== shape ||
        shape.text !== text ||
        geometryContext(store, current, shape) !== snapshot ||
        !safeGeometry(next)
      )
        return false;
      const changedSize =
        next.width !== expected.width || next.height !== expected.height;
      let bound = new Bound(next.x, next.y, next.width, next.height);
      try {
        // Moving alone must preserve the existing actual dimensions. Native
        // resizing may increase a requested dimension to fit authored text.
        if (changedSize) bound = normalizeShapeBound(shape, bound);
      } catch {
        return false;
      }
      if (
        !safeGeometry({
          x: bound.x,
          y: bound.y,
          width: bound.w,
          height: bound.h,
        }) ||
        !resolveGroup(store, groupId, { memberId, bound })
      )
        return false;
      const xywh = bound.serialize();
      if (shape.xywh === xywh) return true;
      store.captureSync();
      try {
        surface.updateElement(memberId, { xywh });
      } catch {
        return false;
      } finally {
        store.captureSync();
      }
      return shape.xywh === xywh;
    },
  };
}

export type ProjectedShape = {
  id: string;
  bounds: ComponentBounds;
  shape: ShapeType;
  rotate: number;
  fill: string;
  stroke: string;
  width: number;
  dash: boolean;
  radius: number;
  label: string;
  fontSize: number;
  color: string;
  editable: boolean;
  styleFields: GroupShapeField[];
  geometryEditable: boolean;
};
type ProjectedEdge = {
  id: string;
  points: Point[];
  stroke: string;
  width: number;
  dash: boolean;
  label: string;
};

export type GroupProjection = {
  bounds: ComponentBounds;
  shapes: ProjectedShape[];
  connectors: ProjectedEdge[];
};

/** Enumerate only the descendants of the named supported group. */
export function groupBindingMembers(
  store: Store,
  groupId: string
): GroupBindingMember[] | undefined {
  const resolved = resolveGroup(store, groupId);
  if (!resolved) return;
  return [
    ...resolved.shapes.map(shape => ({ id: shape.id, kind: 'shape' as const })),
    ...resolved.connectors.map(({ edge }) => ({
      id: edge.id,
      kind: 'connector' as const,
    })),
  ];
}

/** Exact native identity and hierarchy for delayed canonical cell edits.
 * A member's linked values can be shared, but locked or detached groups must
 * not become editing routes into the source sheet. */
export function captureGroupBindingMember(
  store: Store,
  groupId: string,
  member: GroupBindingMember
) {
  const surface = getSurfaceBlock(store);
  const resolved = resolveGroup(store, groupId);
  if (!surface || !resolved) return;
  const native = surface.getElementById(member.id);
  if (
    (member.kind === 'shape' && !(native instanceof ShapeElementModel)) ||
    (member.kind === 'connector' &&
      !(native instanceof ConnectorElementModel)) ||
    !(
      native instanceof ShapeElementModel ||
      native instanceof ConnectorElementModel
    )
  )
    return;
  const path = resolved.parents.get(member.id);
  if (!path?.length) return;
  const ancestors = path.map(id => surface.getElementById(id));
  const current = () => {
    const group = resolveGroup(store, groupId);
    const nextPath = group?.parents.get(member.id);
    if (
      !group ||
      group.group !== resolved.group ||
      group.group.group ||
      store.readonly ||
      getSurfaceBlock(store) !== surface ||
      surface.getElementById(member.id) !== native ||
      native.isLocked() ||
      native.hidden ||
      native.group?.id !== path.at(-1) ||
      !nextPath ||
      nextPath.length !== path.length ||
      nextPath.some((id, index) => id !== path[index])
    )
      return false;
    return path.every((id, index) => {
      const parent = surface.getElementById(id);
      return (
        parent === ancestors[index] &&
        parent instanceof GroupElementModel &&
        !parent.isLocked() &&
        !parent.hidden &&
        parent.group?.id === path[index - 1]
      );
    });
  };
  return current() ? current : undefined;
}

/** Ephemeral view data only. An authorized instance observer may supply live
 * values, otherwise use authored fallback. Never read another editor's cache. */
export function projectGroup(
  store: Store,
  groupId: string,
  theme = ColorScheme.Light,
  live?: GroupLiveOverlay
): GroupProjection | null {
  const resolved = resolveGroup(store, groupId);
  if (!resolved) return null;
  const value = (key: string) => live?.values.get(key);
  const text = (key: string) => {
    const v = value(key);
    return typeof v === 'string' ? v : undefined;
  };
  const width = (key: string) => {
    const v = value(key);
    return typeof v === 'number' ? v : undefined;
  };
  return {
    bounds: resolved.bounds,
    shapes: resolved.shapes.map(shape => ({
      id: shape.id,
      bounds: { x: shape.x, y: shape.y, width: shape.w, height: shape.h },
      shape: shape.shapeType,
      rotate: shape.rotate,
      fill:
        text(canvasStyleBindingKey('shape', shape.id, 'fillColor')) ??
        (shape.filled
          ? staticColor(shape.fillColor, '#a5c7f5', theme)
          : 'none'),
      stroke:
        shape.strokeStyle === StrokeStyle.None
          ? 'none'
          : (text(canvasStyleBindingKey('shape', shape.id, 'strokeColor')) ??
            staticColor(shape.strokeColor, 'currentColor', theme)),
      width:
        width(canvasStyleBindingKey('shape', shape.id, 'strokeWidth')) ??
        bounded(shape.strokeWidth, 0, 24, 1),
      dash: shape.strokeStyle === StrokeStyle.Dash,
      radius: bounded(shape.radius, 0, 0.5, 0) * Math.min(shape.w, shape.h),
      label:
        text(canvasLabelBindingKey('shape', shape.id)) ??
        shape.text?.toString() ??
        '',
      fontSize: bounded(shape.fontSize, 8, 144, 16),
      color: staticColor(shape.color, 'currentColor', theme),
      editable:
        !shape.isLocked() &&
        plainLabel(shape) &&
        !hasLabelBinding(store, shape.id),
      styleFields: groupShapeFields.filter(field =>
        canEditStyle(store, shape, field)
      ),
      geometryEditable: !!geometryContext(store, resolved, shape),
    })),
    connectors: resolved.connectors.map(({ edge, points }) => ({
      id: edge.id,
      points,
      stroke:
        edge.strokeStyle === StrokeStyle.None
          ? 'none'
          : (text(canvasStyleBindingKey('connector', edge.id, 'stroke')) ??
            staticColor(edge.stroke, 'currentColor', theme)),
      width:
        width(canvasStyleBindingKey('connector', edge.id, 'strokeWidth')) ??
        bounded(edge.strokeWidth, 0, 24, 1),
      dash: edge.strokeStyle === StrokeStyle.Dash || !!edge.dotted,
      label:
        text(canvasLabelBindingKey('connector', edge.id)) ??
        (edge.labelDisplay ? (edge.text?.toString() ?? '') : ''),
    })),
  };
}

/** Capture the exact native text identity for an authorized delayed edit.
 * Revalidate original group membership, source binding and expected string
 * after the caller's asynchronous permission refresh. */
export function captureGroupLabel(
  store: Store,
  groupId: string,
  memberId: string
) {
  const shape = resolveGroup(store, groupId)?.shapes.find(
    member => member.id === memberId
  );
  const text = shape?.text;
  if (
    !shape ||
    !text ||
    !plainLabel(shape) ||
    shape.isLocked() ||
    hasLabelBinding(store, memberId)
  )
    return undefined;
  const expected = text.toString();
  return {
    expected,
    write: (next: string) => {
      const current = resolveGroup(store, groupId)?.shapes.find(
        member => member.id === memberId
      );
      if (
        store.readonly ||
        current !== shape ||
        current.text !== text ||
        current.isLocked() ||
        !plainLabel(current) ||
        hasLabelBinding(store, memberId) ||
        text.toString() !== expected ||
        next.length > maxLabelLength
      )
        return false;
      if (next === expected) return true;
      // A single native Yjs edit group, preserving the original Y.Text object.
      let prefix = 0;
      while (prefix < next.length && next[prefix] === expected[prefix])
        prefix++;
      let suffix = 0;
      while (
        suffix < next.length - prefix &&
        suffix < expected.length - prefix &&
        next[next.length - 1 - suffix] ===
          expected[expected.length - 1 - suffix]
      )
        suffix++;
      store.captureSync();
      store.transact(() => {
        text.delete(prefix, expected.length - prefix - suffix);
        text.insert(prefix, next.slice(prefix, next.length - suffix));
      });
      store.captureSync();
      return text.toString() === next;
    },
  };
}
