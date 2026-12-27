/**
 * Round polyline corners without changing the saved route or endpoints.
 * Each trim is capped at half of both adjacent segments, so neighboring
 * corners never consume each other's straight segment.
 */
export function roundedPolylinePath(
  points: readonly (readonly number[])[],
  radius: number
): string {
  if (!points.length) return '';
  const coordinates = points.map(p => [p[0], p[1]] as const);
  const out = [`M ${coordinates[0].join(' ')}`];
  const r = Number.isFinite(radius) ? Math.max(0, radius) : 0;
  for (let i = 1; i < coordinates.length - 1; i++) {
    const [x, y] = coordinates[i];
    const [ax, ay] = coordinates[i - 1];
    const [bx, by] = coordinates[i + 1];
    const a = Math.hypot(ax - x, ay - y);
    const b = Math.hypot(bx - x, by - y);
    const cross = (ax - x) * (by - y) - (ay - y) * (bx - x);
    const trim = Math.min(r, a / 2, b / 2);
    if (!trim || Math.abs(cross) < 1e-8) {
      out.push(`L ${x} ${y}`);
      continue;
    }
    const before = [x + ((ax - x) * trim) / a, y + ((ay - y) * trim) / a];
    const after = [x + ((bx - x) * trim) / b, y + ((by - y) * trim) / b];
    out.push(`L ${before.join(' ')} Q ${x} ${y} ${after.join(' ')}`);
  }
  if (coordinates.length > 1) out.push(`L ${coordinates.at(-1)!.join(' ')}`);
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
