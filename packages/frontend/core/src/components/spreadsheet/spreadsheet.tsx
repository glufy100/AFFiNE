import './grid.css';

import type { Editor } from '@affine/core/modules/editor';
import { useTranslation } from '@affine/i18n';
import { EdgelessRootBlockComponent } from '@blocksuite/affine/blocks/root';
import type { BlockComponent } from '@blocksuite/affine/std';
import { useLiveData } from '@toeverything/infra';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import type { ChartPlacementActions } from './chart-panel';
import { mountSpreadsheet, type SpreadsheetViewport } from './grid';
import { mountCanvasIntegrations, mountTableReferences } from './integration';
import { sheetIsOpen, type SheetMap, subscribeToSheet } from './model';
import type { PinnedRelationContext } from './pinned-database-picker';

export function useSpreadsheetMode(editor: Parameters<typeof sheetIsOpen>[0]) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeToSheet(editor, listener),
    [editor]
  );
  const snapshot = useCallback(() => sheetIsOpen(editor), [editor]);
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

type ViewportOwner = Parameters<typeof sheetIsOpen>[0];
const savedViewports = new WeakMap<ViewportOwner, SpreadsheetViewport>();

// An editor may be open in more than one split view. Bind the controls to
// its own header and keep them inside the panel when no header is mounted.
const actionSlots = new WeakMap<
  object,
  { target?: HTMLElement; controls?: HTMLElement; home?: HTMLElement }
>();
function registerActions(
  owner: object,
  part: 'target' | 'controls',
  node: HTMLElement
) {
  const slot = actionSlots.get(owner) ?? {};
  actionSlots.set(owner, slot);
  slot[part] = node;
  if (part === 'controls') slot.home = node.parentElement ?? undefined;
  if (slot.target && slot.controls) slot.target.append(slot.controls);
  return () => {
    if (slot[part] !== node) return;
    if (part === 'controls') node.remove();
    else if (slot.controls) slot.home?.prepend(slot.controls);
    delete slot[part];
    if (part === 'controls') delete slot.home;
  };
}

const libraries = new WeakMap<Editor, () => void>();
export function openSpreadsheetLibrary(editor: Editor) {
  libraries.get(editor)?.();
}

export function SpreadsheetHeaderActions({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      ref.current ? registerActions(editor, 'target', ref.current) : undefined,
    [editor]
  );
  return (
    <div
      ref={ref}
      className="spreadsheet-header-actions"
      data-testid="sheet-header-actions"
    />
  );
}

export function SpreadsheetPanel({
  editor,
  map,
  readonly,
  initialCell,
  viewportOwner,
  placement,
  pinnedRelation,
}: {
  editor: Editor;
  map: SheetMap;
  readonly: boolean;
  initialCell?: string;
  viewportOwner?: ViewportOwner;
  placement: ChartPlacementActions;
  pinnedRelation?: PinnedRelationContext;
}) {
  const {
    i18n: { language },
  } = useTranslation();
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    const dispose = mountSpreadsheet(container.current, map, readonly, {
      initialCell,
      pinnedRelation,
      registerLibrary(show) {
        libraries.set(editor, show);
        return () => {
          if (libraries.get(editor) === show) libraries.delete(editor);
        };
      },
      ...(viewportOwner
        ? {
            savedViewport: savedViewports.get(viewportOwner),
            onViewportChange: (state: SpreadsheetViewport) => {
              savedViewports.set(viewportOwner, state);
            },
          }
        : {}),
      ...placement,
    });
    const controls = container.current.querySelector<HTMLElement>(
      '.spreadsheet-controls'
    );
    const unregister =
      controls && registerActions(editor, 'controls', controls);
    return () => {
      unregister?.();
      dispose();
    };
  }, [
    editor,
    map,
    readonly,
    initialCell,
    viewportOwner,
    placement,
    pinnedRelation,
    language,
  ]);

  return <div ref={container} className="spreadsheet-panel" />;
}

export function SpreadsheetIntegrations({
  editor,
  mode,
  readonly,
  placement,
}: {
  editor: Editor;
  mode: string;
  readonly: boolean;
  placement: ChartPlacementActions;
}) {
  const {
    i18n: { language },
  } = useTranslation();
  const container = useLiveData(editor.editorContainer$);

  useEffect(() => {
    if (!container || container.mode !== mode) return;
    const { view } = container.std;
    const mounted = new Map<string, () => void>();

    // A view can be replaced while its Lit update is still pending. Only
    // attach to the current instance and release observers on removal.
    function detach(id: string) {
      mounted.get(id)?.();
      mounted.delete(id);
    }
    function attach(block: BlockComponent) {
      const { id, flavour } = block.model;
      if (
        (mode === 'page' || mode === 'edgeless') &&
        flavour === 'affine:table'
      ) {
        detach(id);
        mounted.set(id, mountTableReferences(block, editor, readonly));
      }
      if (mode !== 'edgeless' || !(block instanceof EdgelessRootBlockComponent))
        return;
      block.updateComplete
        .then(() => {
          if (
            subscription.closed ||
            view.getBlock(id) !== block ||
            !block.backgroundElm
          )
            return;
          detach(id);
          mounted.set(
            id,
            mountCanvasIntegrations(
              block.backgroundElm,
              block.gfx.viewport,
              editor,
              readonly,
              placement
            )
          );
        })
        .catch(error => {
          console.error('Failed to mount the spreadsheet on the canvas', error);
        });
    }
    const subscription = view.viewUpdated.subscribe(event => {
      if (event.type !== 'block') return;
      if (event.method === 'delete') detach(event.id);
      else attach(event.view);
    });
    view.views.forEach(attach);
    return () => {
      subscription.unsubscribe();
      mounted.forEach(dispose => dispose());
      mounted.clear();
    };
  }, [container, editor, mode, readonly, placement, language]);

  return null;
}
