import { type BlockComponent, BlockSelection } from '@blocksuite/affine/std';

// Non-text widgets need an explicit block selection, since their controls
// are excluded from native text range synchronization. Keep controls usable.
export function installWidgetSelection(block: BlockComponent) {
  const select = (event: MouseEvent) => {
    if (
      event
        .composedPath()
        .some(
          node =>
            node instanceof HTMLElement &&
            node.matches(
              'button, input, select, textarea, a, [contenteditable="true"]'
            ) &&
            block.contains(node)
        )
    ) {
      if (block.selected$.value) block.selection.clear(['block']);
      return;
    }
    if (!block.selected$.value) {
      block.rootComponent?.focus({ preventScroll: true });
      const caret = block.ownerDocument.getSelection();
      if (caret?.anchorNode && block.host.contains(caret.anchorNode)) {
        caret.removeAllRanges();
      }
      if (!block.store.readonly) block.store.captureSync();
      block.selection.setGroup('note', [
        block.selection.create(BlockSelection, { blockId: block.blockId }),
      ]);
    }
    event.stopPropagation();
  };
  block.addEventListener('click', select, true);
  block.disposables.add(() => block.removeEventListener('click', select, true));
}
