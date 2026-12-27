/**
 * Return sampled fragments of a polyline outside a swept eraser capsule.
 * null means unchanged (including bounded-cost refusal); [] means entirely
 * erased. Pressure is interpolated along sampled segments.
 */
export function eraseStroke(
  stroke: readonly (readonly number[])[],
  eraser: readonly (readonly number[])[],
  radius: number
): number[][][] | null {
  if (
    !stroke.length ||
    !eraser.length ||
    !Number.isFinite(radius) ||
    radius <= 0 ||
    eraser.length > 512 ||
    stroke.length > 4096
  )
    return null;
  const minX = Math.min(...eraser.map(p => p[0])) - radius;
  const maxX = Math.max(...eraser.map(p => p[0])) + radius;
  const minY = Math.min(...eraser.map(p => p[1])) - radius;
  const maxY = Math.max(...eraser.map(p => p[1])) + radius;
  if (
    stroke.every(p => p[0] < minX) ||
    stroke.every(p => p[0] > maxX) ||
    stroke.every(p => p[1] < minY) ||
    stroke.every(p => p[1] > maxY)
  )
    return null;
  const sampled: number[][] = [[...stroke[0]]];
  for (let i = 1; i < stroke.length; i++) {
    const a = stroke[i - 1],
      b = stroke[i];
    const count = Math.max(
      1,
      Math.ceil(
        Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(0.5, radius / 3)
      )
    );
    if (sampled.length + count > 4096) return null;
    for (let n = 1; n <= count; n++) {
      const t = n / count;
      sampled.push(a.map((v, k) => v + ((b[k] ?? v) - v) * t));
    }
  }
  const r2 = radius * radius;
  const hit = (p: number[]) => {
    if (p[0] < minX || p[0] > maxX || p[1] < minY || p[1] > maxY) return false;
    for (let i = 0; i < eraser.length; i++) {
      const a = eraser[Math.max(0, i - 1)],
        b = eraser[i];
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        d = dx * dx + dy * dy;
      const t = d
        ? Math.max(
            0,
            Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d)
          )
        : 0;
      const x = p[0] - (a[0] + t * dx),
        y = p[1] - (a[1] + t * dy);
      if (x * x + y * y <= r2) return true;
    }
    return false;
  };
  const out: number[][][] = [];
  let current: number[][] = [],
    changed = false;
  for (const p of sampled) {
    if (hit(p)) {
      changed = true;
      if (current.length) out.push(current);
      current = [];
    } else current.push(p);
  }
  if (current.length) out.push(current);
  return changed ? out : null;
}
