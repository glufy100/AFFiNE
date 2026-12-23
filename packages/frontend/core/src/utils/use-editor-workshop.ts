import { DebugLogger } from '@affine/debug';
import { useLiveData, useService } from '@toeverything/infra';
import { useEffect } from 'react';

import { useGuard } from '../components/guard';
import { DocsService } from '../modules/doc';
import type { FolderNode } from '../modules/organize';
import { WorkspaceLocalState, WorkspaceService } from '../modules/workspace';
import {
  installWorkshop,
  prepareWorkshop,
  workshopKey,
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
