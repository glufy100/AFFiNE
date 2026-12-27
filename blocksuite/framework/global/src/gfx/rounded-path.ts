/**
 * Round polyline corners without changing the saved route or endpoints.
 * Each trim is capped at half of both adjacent segments, so neighboring
 * corners never consume each other's straight segment.
 */
export function roundedPolylinePath(
  points: readonly (readonly number[])[],
  radius: number,
  others: readonly (readonly (readonly number[])[])[] = [],
  jumpRadius = 0
): string {
  if (!points.length) return '';
  const coordinates = points.map(p => [p[0], p[1]] as const);
  const out = [`M ${coordinates[0].join(' ')}`];
  const r = Number.isFinite(radius) ? Math.max(0, radius) : 0;
  let previous: readonly number[] = coordinates[0];
  const jump = Number.isFinite(jumpRadius) ? Math.max(0, jumpRadius) : 0;
  const line = (end: readonly number[]) => {
    const dx = end[0] - previous[0],
      dy = end[1] - previous[1],
      length = Math.hypot(dx, dy);
    if (
      jump &&
      length > jump * 2 &&
      others.length <= 128 &&
      others.reduce((n, p) => n + p.length, 0) <= 2048
    ) {
      const crossings: number[] = [];
      for (const path of others)
        for (let j = 1; j < path.length; j++) {
          const a = path[j - 1],
            b = path[j],
            ex = b[0] - a[0],
            ey = b[1] - a[1];
          const denominator = dx * ey - dy * ex;
          if (Math.abs(denominator) < 1e-8) continue;
          const ax = a[0] - previous[0],
            ay = a[1] - previous[1];
          const t = (ax * ey - ay * ex) / denominator,
            u = (ax * dy - ay * dx) / denominator;
          if (
            t * length > jump &&
            (1 - t) * length > jump &&
            u > 0.00001 &&
            u < 0.99999
          )
            crossings.push(t);
        }
      let last = -1;
      const ux = dx / length,
        uy = dy / length;
      for (const t of crossings.sort((a, b) => a - b)) {
        if (last >= 0 && (t - last) * length < 2 * jump) continue;
        const cx = previous[0] + t * dx,
          cy = previous[1] + t * dy;
        out.push(
          `L ${cx - ux * jump} ${cy - uy * jump} Q ${cx - uy * jump * 2} ${cy + ux * jump * 2} ${cx + ux * jump} ${cy + uy * jump}`
        );
        last = t;
      }
    }
    out.push(`L ${end.join(' ')}`);
    previous = end;
  };
  for (let i = 1; i < coordinates.length - 1; i++) {
    const [x, y] = coordinates[i];
    const [ax, ay] = coordinates[i - 1];
    const [bx, by] = coordinates[i + 1];
    const a = Math.hypot(ax - x, ay - y);
    const b = Math.hypot(bx - x, by - y);
    const cross = (ax - x) * (by - y) - (ay - y) * (bx - x);
    const trim = Math.min(r, a / 2, b / 2);
    if (!trim || Math.abs(cross) < 1e-8) {
      line([x, y]);
      continue;
    }
    const before = [x + ((ax - x) * trim) / a, y + ((ay - y) * trim) / a];
    const after = [x + ((bx - x) * trim) / b, y + ((by - y) * trim) / b];
    line(before);
    out.push(`Q ${x} ${y} ${after.join(' ')}`);
    previous = after;
  }
  if (coordinates.length > 1) line(coordinates[coordinates.length - 1]);
  return out.join(' ');
}

// Move an interior axis-aligned segment while preserving both anchor points.
export function moveOrthogonalSegment(
  path: readonly (readonly number[])[],
  segment: number,
  delta: number
): [number, number][] | null {
  if (!Number.isFinite(delta) || segment < 1 || segment >= path.length - 2)
    return null;
  const points = path.map(p => [p[0], p[1]] as [number, number]);
  const a = points[segment],
    b = points[segment + 1];
  if (a[0] === b[0] && a[1] !== b[1]) {
    a[0] += delta;
    b[0] += delta;
  } else if (a[1] === b[1] && a[0] !== b[0]) {
    a[1] += delta;
    b[1] += delta;
  } else return null;
  // Do not turn adjacent non-orthogonal paths into unexpected geometry.
  if (
    points.some(
      (p, i) => i > 0 && p[0] !== points[i - 1][0] && p[1] !== points[i - 1][1]
    )
  )
    return null;
  return points.slice(1, -1);
}
