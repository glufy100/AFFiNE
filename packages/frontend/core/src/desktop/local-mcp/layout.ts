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
// With no editor mounted, straight chords approximate automatic routes.
// Explicit user bends remain fixed during layout.
export function inspectLayout(boxes: Map<string, Box>, links: Link[]) {
  const overlaps: string[][] = [],
    crossings: string[][] = [];
  const ids = [...boxes.keys()];
  for (const [i, id] of ids.entries())
    for (const other of ids.slice(i + 1)) {
      if (intersects(requireBox(boxes, id), requireBox(boxes, other)))
        overlaps.push([id, other]);
    }
  const paths = links.map(l => [
    at(requireBox(boxes, l.from), l.start),
    ...l.via,
    at(requireBox(boxes, l.to), l.end),
  ]);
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
  return {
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
