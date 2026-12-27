import { DebugLogger } from '@affine/debug';
import {
  useLiveData,
  useService,
  useServiceOptional,
} from '@toeverything/infra';
import { useCallback, useEffect, useRef } from 'react';

import { useGuard } from '../components/guard';
import { setSheetOpen } from '../components/spreadsheet/model';
import { DocsService } from '../modules/doc';
import { EditorService } from '../modules/editor';
import { GuardService } from '../modules/permissions';
import { WorkbenchService } from '../modules/workbench';
import type { FolderNode } from '../modules/organize';
import { WorkspaceLocalState, WorkspaceService } from '../modules/workspace';
import {
  installWorkshop,
  prepareWorkshop,
  welcomeGuideKey,
  workshopKey,
  workshopOptions,
} from './editor-workshop';

const logger = new DebugLogger('editor-workshop');

// Older demo profiles have already imported both starter pages. Give them
// the workshop once, without rewriting either page or restoring removed links.
export function useEditorWorkshop(folders: FolderNode[], loading: boolean) {
  const docs = useService(DocsService);
  const local = useService(WorkspaceService).workspace.flavour === 'local';
  const state = useService(WorkspaceLocalState);
  const ready = useLiveData(docs.list.isReady$);
  const canCreate = useGuard('Workspace_CreateDoc');
  useEffect(() => {
    if (!local || loading || !canCreate || !ready || state.get(workshopKey))
      return;
    const folder = folders.find(f => f.name$.value === 'First Folder');
    if (!folder) return;
    const records = docs.list.docs$.value.filter(d => !d.trash$.value);
    if (
      !records.some(d => d.title$.value.trim() === 'Getting Started') ||
      !records.some(
        d =>
          d.title$.value === 'How to use folder and Tags' &&
          folder.children$.value.some(
            child => child.type$.value === 'doc' && child.data$.value === d.id
          )
      )
    )
      return;
    let active = true;
    prepareWorkshop()
      .then(() => {
        if (active) installWorkshop(docs, folder, state);
      })
      .catch((error: unknown) =>
        logger.error('Failed to install the editor workshop', error)
      );
    return () => {
      active = false;
    };
  }, [canCreate, docs, folders, loading, local, ready, state]);
}

// Explicit sidebar action: current workspaces need not be reset, and an old
// workshop (including any personal edits) is never overwritten.
export function useOpenWelcomeGuide() {
  const docs = useService(DocsService);
  const state = useService(WorkspaceLocalState);
  const guard = useService(GuardService);
  const workbench = useService(WorkbenchService).workbench;
  const editor = useServiceOptional(EditorService)?.editor;
  const canCreate = useGuard('Workspace_CreateDoc');
  const ready = useLiveData(docs.list.isReady$);
  const pending = useRef(false);
  const open = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    try {
      await prepareWorkshop();
      if (!(await guard.can('Workspace_CreateDoc'))) return;
      const savedId = state.get<string>(welcomeGuideKey);
      let record = savedId ? docs.list.doc$(savedId).value : undefined;
      if (!record || record.trash$.value) {
        record = docs.createDoc(workshopOptions());
        state.set(welcomeGuideKey, record.id);
      }
      if (editor?.doc.id === record.id) {
        setSheetOpen(editor, false);
        editor.setMode('page');
      }
      workbench.openDoc({ docId: record.id, mode: 'page' });
    } catch (error) {
      logger.error('Failed to open the welcome guide', error);
    } finally {
      pending.current = false;
    }
  }, [docs, state, guard, editor, workbench]);
  return ready && canCreate ? open : undefined;
}
