import './grid.css';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import type { InsertChartImage } from './chart-panel';
import { mountSpreadsheet } from './grid';
import { mountSpreadsheetIntegrations } from './integration';
import { sheetIsOpen, type SheetMap, subscribeToSheet } from './model';

export function useSpreadsheetMode(editor: Parameters<typeof sheetIsOpen>[0]) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeToSheet(editor, listener),
    [editor]
  );
  const snapshot = useCallback(() => sheetIsOpen(editor), [editor]);
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

export function SpreadsheetPanel({
  map,
  readonly,
  initialCell,
  insertChartImage,
  placeChart,
}: {
  map: SheetMap;
  readonly: boolean;
  initialCell?: string;
  insertChartImage?: InsertChartImage;
  placeChart?: (key: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    return mountSpreadsheet(container.current, map, readonly, {
      initialCell,
      insertChartImage,
      placeChart,
    });
  }, [map, readonly, initialCell, insertChartImage, placeChart]);

  return <div ref={container} className="spreadsheet-panel" />;
}

export function SpreadsheetIntegrations({
  editor,
  mode,
  readonly,
}: {
  editor: Parameters<typeof mountSpreadsheetIntegrations>[1];
  mode: string;
  readonly: boolean;
}) {
  const anchor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!anchor.current) return;
    return mountSpreadsheetIntegrations(anchor.current, editor, mode, readonly);
  }, [editor, mode, readonly]);

  return <div hidden ref={anchor} />;
}
