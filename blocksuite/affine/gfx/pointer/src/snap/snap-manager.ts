import { OverlayIdentifier } from '@blocksuite/affine-block-surface';
import {
  ConnectorElementModel,
  MindmapElementModel,
} from '@blocksuite/affine-model';
import { type Bound } from '@blocksuite/global/gfx';
import {
  type DragExtensionInitializeContext,
  type ExtensionDragMoveContext,
  type GfxModel,
  InteractivityExtension,
} from '@blocksuite/std/gfx';

import { AdaptiveStrideController } from './adaptive-load-controller';
import type { SnapOverlay } from './snap-overlay';

export class SnapExtension extends InteractivityExtension {
  static override key = 'snap-manager';

  private static readonly MAX_ALIGN_SKIP_STRIDE = 3;

  private static readonly ALIGN_HEAVY_COST_MS = 5;

  private static readonly ALIGN_RECOVERY_COST_MS = 2;

  get snapOverlay() {
    return this.std.getOptional(
      OverlayIdentifier('snap-manager')
    ) as SnapOverlay;
  }

  override mounted(): void {
    this.action.onDragInitialize(
      (initContext: DragExtensionInitializeContext) => {
        const snapOverlay = this.snapOverlay;

        // Endpoint drags are owned by ConnectorSnap, including fixed anchors.
        if (
          !snapOverlay ||
          initContext.elements.every(el => el instanceof ConnectorElementModel)
        ) {
          return {};
        }

        const keyboard = this.gfx.keyboard;
        let alignBound: Bound | null = null;
        const alignStride = new AdaptiveStrideController({
          heavyCostMs: SnapExtension.ALIGN_HEAVY_COST_MS,
          maxStride: SnapExtension.MAX_ALIGN_SKIP_STRIDE,
          recoveryCostMs: SnapExtension.ALIGN_RECOVERY_COST_MS,
        });

        return {
          onDragStart() {
            alignBound = snapOverlay.setMovingElements(
              initContext.elements,
              initContext.elements.reduce((pre, elem) => {
                if (elem.group instanceof MindmapElementModel) {
                  pre.push(elem.group);
                }

                return pre;
              }, [] as GfxModel[])
            );
            alignStride.reset();
          },
          onDragMove(context: ExtensionDragMoveContext) {
            if (
              context.elements.length === 0 ||
              !alignBound ||
              alignBound.w === 0 ||
              alignBound.h === 0
            ) {
              return;
            }

            if (alignStride.shouldSkip()) {
              return;
            }

            const currentBound = alignBound.moveDelta(context.dx, context.dy);
            const alignStart = performance.now();
            const alignRst = snapOverlay.align(currentBound);
            const alignCost = performance.now() - alignStart;
            alignStride.reportCost(alignCost);

            const constrained = keyboard.shiftKey$.peek();
            if (!constrained || context.dx !== 0) context.dx += alignRst.dx;
            if (!constrained || context.dy !== 0) context.dy += alignRst.dy;
          },
          clear() {
            alignBound = null;
            alignStride.reset();
            snapOverlay.clear();
          },
        };
      }
    );

    this.action.onElementResize(() => {
      const snapOverlay = this.snapOverlay;

      if (!snapOverlay) {
        return {};
      }

      return {
        onResizeStart(context) {
          snapOverlay.setMovingElements(context.elements);
        },
        onResizeMove(context) {
          const {
            originalBound,
            scaleX,
            scaleY,
            handleSign,
            currentHandlePos,
            elements,
          } = context;
          const rotate = elements.length > 1 ? 0 : elements[0].rotate;
          const alignDirection: ('vertical' | 'horizontal')[] = [];
          const angle = (rotate * Math.PI) / 180;
          const cos = Math.cos(angle),
            sin = Math.sin(angle);
          if (handleSign.x && handleSign.y) {
            alignDirection.push('vertical', 'horizontal');
          } else if (rotate % 90 === 0) {
            const x = handleSign.x * cos - handleSign.y * sin;
            alignDirection.push(Math.abs(x) > 0.5 ? 'horizontal' : 'vertical');
          }

          if (alignDirection.length > 0) {
            const rst = snapOverlay.alignResize(
              currentHandlePos,
              alignDirection
            );

            // The overlay reports world coordinates. Resize scales are local
            // to the rotated element, with the opposite handle held fixed.
            const dx = handleSign.x * (cos * rst.dx + sin * rst.dy);
            const dy = handleSign.y * (-sin * rst.dx + cos * rst.dy);
            if (!originalBound.w || !originalBound.h) return;
            context.suggest({
              scaleX: scaleX + dx / originalBound.w,
              scaleY: scaleY + dy / originalBound.h,
            });
          }
        },
        onResizeEnd() {
          snapOverlay.clear();
        },
      };
    });
  }
}
