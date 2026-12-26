import { notify } from '@affine/component';
import type { Editor } from '@affine/core/modules/editor';
import { useI18n } from '@affine/i18n';
import { track } from '@affine/track';
import {
  DatabaseTableViewIcon,
  EdgelessIcon,
  PageIcon,
} from '@blocksuite/icons/rc';
import { useLiveData } from '@toeverything/infra';
import { useCallback, useSyncExternalStore } from 'react';

import {
  defaultViewKey,
  setDefaultDocumentMode,
  sheetMap,
  subscribeToSheet,
} from './model';

const choices = [
  { mode: 'page', Icon: PageIcon },
  { mode: 'edgeless', Icon: EdgelessIcon },
  { mode: 'spreadsheet', Icon: DatabaseTableViewIcon },
] as const;

export function useDefaultModeOptions(editor: Editor) {
  const t = useI18n();
  const primary = useLiveData(editor.doc.primaryMode$);
  // A temporary view switch must not hide the action that saves that view.
  const sheetDefault = useSyncExternalStore(
    useCallback(
      (listener: () => void) => subscribeToSheet(editor, listener),
      [editor]
    ),
    () => sheetMap(editor).get(defaultViewKey) === 'sheet',
    () => false
  );
  const current = sheetDefault ? 'spreadsheet' : primary;
  return choices
    .filter(({ mode }) => mode !== current)
    .map(({ mode, Icon }) => ({
      mode,
      Icon,
      label: t[`com.affine.editorDefaultMode.${mode}`](),
      onSelect: () => {
        setDefaultDocumentMode(editor, mode);
        track.$.header.docOptions.switchPageMode({ mode });
        notify.success({
          title: t['com.affine.toastMessage.defaultMode.page.title'](),
          message: t[`com.affine.toastMessage.defaultMode.${mode}.message`](),
        });
      },
    }));
}
