import { z } from 'zod';

export const CanvasGridSchema = z.object({
  style: z.enum(['auto', 'none', 'dots', 'lines']).default('auto'),
  step: z.number().int().min(4).max(256).default(20),
  grid: z.boolean().default(false),
  objects: z.boolean().default(true),
  guides: z.boolean().default(true),
  guideX: z.number().min(-1e6).max(1e6).optional(),
  guideY: z.number().min(-1e6).max(1e6).optional(),
  lockRatio: z.boolean().default(false),
});
export type CanvasGrid = z.infer<typeof CanvasGridSchema>;
export const defaultCanvasGrid = CanvasGridSchema.parse({});

// A zero correction is a real match. Never pull an exact anchor off a guide.
export function snapAxis(
  value: number,
  size: number,
  guide: number | undefined,
  settings: CanvasGrid,
  tolerance: number
) {
  if (settings.guides && guide !== undefined) {
    const offsets = [
      guide - value,
      guide - value - size / 2,
      guide - value - size,
    ];
    const nearest = offsets.reduce((a, b) =>
      Math.abs(a) <= Math.abs(b) ? a : b
    );
    if (Math.abs(nearest) <= tolerance) return nearest;
  }
  if (!settings.grid) return 0;
  const delta = Math.round(value / settings.step) * settings.step - value;
  return Math.abs(delta) <= tolerance ? delta : 0;
}

// Numeric edits are independent of pointer snapping. Only change the
// companion dimension when proportion locking was explicitly requested.
export function preciseBounds(
  box: { x: number; y: number; w: number; h: number },
  field: 'x' | 'y' | 'w' | 'h',
  value: number,
  lock: boolean
) {
  const { x, y, w, h } = box;
  const next = { x, y, w, h, [field]: value };
  if (lock && field === 'w') next.h = (h * value) / w;
  if (lock && field === 'h') next.w = (w * value) / h;
  if (
    !Object.values(next).every(Number.isFinite) ||
    Math.abs(next.x) > 1e6 ||
    Math.abs(next.y) > 1e6 ||
    next.w < 1 ||
    next.h < 1 ||
    next.w > 1e6 ||
    next.h > 1e6
  )
    return;
  return next;
}
