export function requireBox(boxes: Map<string, Box>, id: string) {
  const box = boxes.get(id);
  if (!box) throw new Error('Missing shape in diagram.');
  return box;
}

export type Box = { x: number; y: number; width: number; height: number };
type Point = [number, number];
export type Link = {
  from: string;
  to: string;
  start: Point;
  end: Point;
  via: Point[];
  id?: string;
  locked?: boolean;
  curve?: boolean;
  label?: { width: number; height: number; distance: number };
};
export function at(box: Box, ratio: Point): Point {
  return [box.x + box.width * ratio[0], box.y + box.height * ratio[1]];
}
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}
function turn([x, y]: Point, [u, v]: Point, [a, b]: Point) {
  return (u - x) * (b - y) - (v - y) * (a - x);
}
function crosses(a: Point, b: Point, c: Point, d: Point) {
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}
function pathOf(boxes: Map<string, Box>, link: Link) {
  return [
    at(requireBox(boxes, link.from), link.start),
    ...link.via,
    at(requireBox(boxes, link.to), link.end),
  ];
}
function length(a: Point, b: Point) {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}
// Clip each segment against the interior. Touching a boundary is allowed.
function touches(path: Point[], box: Box) {
  return path.some(([x, y], i) => {
    if (!i) return false;
    const [a, b] = path[i - 1];
    let low = 0,
      high = 1;
    for (const [start, delta, min, max] of [
      [a, x - a, box.x, box.x + box.width],
      [b, y - b, box.y, box.y + box.height],
    ]) {
      if (!delta) {
        if (start <= min || start >= max) return false;
        continue;
      }
      const u = (min - start) / delta,
        v = (max - start) / delta;
      low = Math.max(low, Math.min(u, v));
      high = Math.min(high, Math.max(u, v));
    }
    return low < high;
  });
}
function labelBounds(link: Link, path: Point[]): Box | undefined {
  if (!link.label) return;
  const { width, height, distance } = link.label;
  const segments = path.slice(1).map((p, i) => length(path[i], p));
  let offset = segments.reduce((n, l) => n + l, 0) * distance;
  for (const [i, l] of segments.entries()) {
    if (offset > l) {
      offset -= l;
      continue;
    }
    const t = l ? offset / l : 0;
    const [x, y] = path[i],
      [u, v] = path[i + 1];
    return {
      x: x + (u - x) * t - width / 2,
      y: y + (v - y) * t - height / 2,
      width,
      height,
    };
  }
  return;
}

// Score ports and doglegs against fixed and moving shapes, including those
// outside the selection. Only affected unlocked links may change their route.
export function routeLinks(
  boxes: Map<string, Box>,
  links: Link[],
  moving: Set<string>
) {
  const ports: Point[] = [
    [1, 0.5],
    [0.5, 1],
    [0, 0.5],
    [0.5, 0],
  ];
  const route = (l: Link): Link => {
    if (l.locked || (!moving.has(l.from) && !moving.has(l.to))) return l;
    const a = requireBox(boxes, l.from),
      b = requireBox(boxes, l.to);
    let best = l,
      cost = Infinity;
    for (let i = 0; i < 4; i++) {
      const start = ports[i],
        end = ports[(i + 2) % 4];
      const p = at(a, start),
        q = at(b, end),
        h = i % 2 === 0;
      const delta = h ? q[0] - p[0] : q[1] - p[1];
      if ((i < 2 ? delta : -delta) < 0) continue;
      const [x, y] = p,
        [u, v] = q,
        midX = (x + u) / 2,
        midY = (y + v) / 2;
      const candidates: Point[][] = l.curve
        ? [[]]
        : [
            h
              ? [
                  [midX, y],
                  [midX, v],
                ]
              : [
                  [x, midY],
                  [u, midY],
                ],
            ...(h
              ? [
                  Math.min(a.y, b.y) - 36,
                  Math.max(a.y + a.height, b.y + b.height) + 36,
                ]
              : [
                  Math.min(a.x, b.x) - 36,
                  Math.max(a.x + a.width, b.x + b.width) + 36,
                ]
            ).map(d =>
              h
                ? ([
                    [x + delta / 4, y],
                    [x + delta / 4, d],
                    [u - delta / 4, d],
                    [u - delta / 4, v],
                  ] as Point[])
                : ([
                    [x, y + delta / 4],
                    [d, y + delta / 4],
                    [d, v - delta / 4],
                    [u, v - delta / 4],
                  ] as Point[])
            ),
          ];
      for (const points of candidates) {
        const via = points.filter(
          (p, i) =>
            length(p, points[i - 1] ?? at(a, start)) > 0 && length(p, q) > 0
        );
        const path = [p, ...via, q];
        const label = labelBounds(l, path);
        let score =
          via.length * 6 +
          path.slice(1).reduce((s, p, k) => s + length(path[k], p), 0);
        for (const box of boxes.values()) {
          if (touches(path, box)) score += 100000;
          if (label && intersects(label, box)) score += 10000;
        }
        if (score < cost) {
          best = { ...l, start, end, via };
          cost = score;
        }
      }
    }
    return best;
  };
  return links.map(route);
}

export function inspectLayout(boxes: Map<string, Box>, links: Link[]) {
  const overlaps: string[][] = [],
    crossings: string[][] = [];
  const ids = [...boxes.keys()];
  for (const [i, id] of ids.entries())
    for (const other of ids.slice(i + 1)) {
      if (intersects(requireBox(boxes, id), requireBox(boxes, other)))
        overlaps.push([id, other]);
    }
  const paths = links.map(link => pathOf(boxes, link));
  for (const [i, path] of paths.entries())
    for (let j = i + 1; j < paths.length; j++) {
      const other = paths[j];
      if (
        path.some(
          (a, k) =>
            k > 0 &&
            other.some(
              (c, t) => t > 0 && crosses(path[k - 1], a, other[t - 1], c)
            )
        )
      )
        crossings.push([
          links[i].from,
          links[i].to,
          links[j].from,
          links[j].to,
        ]);
    }
  const collisions: { kind: string; first: string; second: string }[] = [];
  const labels = paths.map((path, i) => labelBounds(links[i], path));
  const key = (i: number) => links[i].id ?? String(i);
  for (const [i, path] of paths.entries()) {
    const label = labels[i];
    for (const [id, box] of boxes) {
      if (touches(path, box))
        collisions.push({ kind: 'line-shape', first: key(i), second: id });
      if (label && intersects(label, box))
        collisions.push({ kind: 'label-shape', first: key(i), second: id });
    }
    for (const [j, other] of labels.entries()) {
      if (!other || i === j) continue;
      if (touches(path, other))
        collisions.push({ kind: 'line-label', first: key(i), second: key(j) });
      if (label && j > i && intersects(label, other))
        collisions.push({ kind: 'label-label', first: key(i), second: key(j) });
    }
  }
  return {
    intersections: collisions.length,
    collisions: collisions.slice(0, 50),
    overlaps: overlaps.length,
    crossings: crossings.length,
    overlapPairs: overlaps.slice(0, 20),
    crossingPairs: crossings.slice(0, 20),
  };
}
export function arrange(
  boxes: Map<string, Box>,
  links: Link[],
  ids: string[],
  right: boolean,
  gap: number
) {
  const pending = new Set(ids);
  const result = new Map(boxes);
  const fixed = Array.from(boxes)
    .filter(([id]) => !pending.has(id))
    .map(([, b]) => b);
  const x = Math.min(...ids.map(id => requireBox(boxes, id).x)),
    y = Math.min(...ids.map(id => requireBox(boxes, id).y));
  let main = right ? x : y;
  const parents = new Map(
    ids.map(id => [id, links.filter(l => l.to === id).map(l => l.from)])
  );
  while (pending.size) {
    // Break a cycle at a deterministic node, then use the normal layer order.
    const layer = [...pending].filter(id =>
      (parents.get(id) ?? []).every(p => !pending.has(p))
    );
    if (!layer.length) layer.push([...pending].sort()[0]);
    const rank = (id: string) => {
      const refs = (parents.get(id) ?? []).filter(p => !pending.has(p));
      const axis = right ? 'y' : 'x';
      return refs.length
        ? refs.reduce((sum, key) => sum + requireBox(result, key)[axis], 0) /
            refs.length
        : requireBox(boxes, id)[axis];
    };
    layer.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    let cross = right ? y : x,
      largest = 0;
    for (const id of layer) {
      const b = { ...requireBox(boxes, id) };
      b[right ? 'x' : 'y'] = main;
      for (;;) {
        b[right ? 'y' : 'x'] = cross;
        const obstacle = fixed.find(o => intersects(o, b));
        if (!obstacle) break;
        cross =
          (right ? obstacle.y + obstacle.height : obstacle.x + obstacle.width) +
          gap;
      }
      largest = Math.max(largest, right ? b.width : b.height);
      cross += (right ? b.height : b.width) + gap;
      result.set(id, b);
      pending.delete(id);
    }
    main += largest + gap;
  }
  return result;
}

type Edge = 'left' | 'right' | 'centerX' | 'top' | 'bottom' | 'centerY';

// These are visible bounds (including rotation). Only the resulting translation
// is applied to the model, so a rotated shape never acquires the size of its AABB.
export function alignBoxes(boxes: Map<string, Box>, ids: string[], edge: Edge) {
  const horizontal = edge === 'left' || edge === 'right' || edge === 'centerX';
  const axis = horizontal ? 'x' : 'y',
    size = horizontal ? 'width' : 'height';
  const selected = ids.map(id => requireBox(boxes, id));
  const start = Math.min(...selected.map(b => b[axis]));
  const end = Math.max(...selected.map(b => b[axis] + b[size]));
  const result = new Map(boxes);
  for (const id of ids) {
    const b = requireBox(boxes, id);
    const value =
      edge === 'left' || edge === 'top'
        ? start
        : edge === 'right' || edge === 'bottom'
          ? end - b[size]
          : (start + end - b[size]) / 2;
    result.set(id, { ...b, [axis]: value });
  }
  return result;
}

export function distributeBoxes(
  boxes: Map<string, Box>,
  ids: string[],
  right: boolean,
  gap?: number
) {
  const axis = right ? 'x' : 'y',
    size = right ? 'width' : 'height';
  const order = [...ids].sort(
    (a, b) =>
      requireBox(boxes, a)[axis] - requireBox(boxes, b)[axis] ||
      a.localeCompare(b)
  );
  const first = requireBox(boxes, order[0]),
    last = requireBox(boxes, order[order.length - 1]);
  const span = last[axis] + last[size] - first[axis];
  const occupied = order.reduce(
    (sum, id) => sum + requireBox(boxes, id)[size],
    0
  );
  const spacing = gap ?? Math.max(0, (span - occupied) / (ids.length - 1));
  const result = new Map(boxes);
  let cursor = first[axis];
  for (const id of order) {
    const box = requireBox(boxes, id);
    result.set(id, { ...box, [axis]: cursor });
    cursor += box[size] + spacing;
  }
  return result;
}

// Sweep in one direction. An obstacle already passed cannot be encountered
// again, and unselected objects (including groups and locks) never move.
export function resolveOverlaps(
  boxes: Map<string, Box>,
  ids: string[],
  right: boolean,
  gap: number
) {
  const axis = right ? 'x' : 'y',
    size = right ? 'width' : 'height';
  const moving = new Set(ids);
  const fixed = [...boxes]
    .filter(([id]) => !moving.has(id))
    .map(([, box]) => box);
  const result = new Map(boxes);
  for (const id of ids) {
    const box = { ...requireBox(boxes, id) };
    fixed.sort((a, b) => a[axis] - b[axis]);
    for (const obstacle of fixed) {
      if (obstacle[axis] >= box[axis] + box[size]) break;
      if (intersects(box, obstacle))
        box[axis] = obstacle[axis] + obstacle[size] + gap;
    }
    fixed.push(box);
    result.set(id, box);
  }
  return result;
}
