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

export function SpreadsheetPanel({
  map,
  readonly,
  initialCell,
  viewportOwner,
  placement,
}: {
  map: SheetMap;
  readonly: boolean;
  initialCell?: string;
  viewportOwner?: ViewportOwner;
  placement: ChartPlacementActions;
}) {
  const {
    i18n: { language },
  } = useTranslation();
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    return mountSpreadsheet(container.current, map, readonly, {
      initialCell,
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
  }, [map, readonly, initialCell, viewportOwner, placement, language]);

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
      if (mode === 'page' && flavour === 'affine:table') {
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
