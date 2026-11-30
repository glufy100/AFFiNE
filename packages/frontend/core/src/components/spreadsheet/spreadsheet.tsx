import './grid.css';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { mountSpreadsheet } from './grid';
import { type SheetMap, sheetIsOpen, subscribeToSheet } from './model';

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
}: {
  map: SheetMap;
  readonly: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    return mountSpreadsheet(container.current, map, readonly);
  }, [map, readonly]);

  return <div ref={container} style={{ height: '100%' }} />;
}
