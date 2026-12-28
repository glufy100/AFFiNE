/**
 * Presentation uses actual editor content: a transition only affects the
 * viewport's opacity and never clones, hides or replaces its document.
 */
export class PresentationTransition {
  private _animation?: Animation;

  cancel() {
    this._animation?.cancel();
    this._animation = undefined;
  }

  play(viewport: HTMLElement, enabled: boolean) {
    this.cancel();
    if (
      !enabled ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      typeof viewport.animate !== 'function'
    ) {
      return;
    }

    this._animation = viewport.animate([{ opacity: 0.35 }, { opacity: 1 }], {
      duration: 220,
      easing: 'ease-out',
    });
  }
}
