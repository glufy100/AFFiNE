import type { Action } from './actions';
import type { SourceServices } from './source';

// A fresh asynchronous grant can expire while another permission is loading.
// Check the observable permissions again on the same turn as the action.
export function hasLiveButtonPermissions(
  { docs, guard }: SourceServices,
  docId: string,
  createsPage: boolean
) {
  return (
    docs.list.nonTrashDocsIds$.value.includes(docId) &&
    guard.can$('Doc_Read', docId).value === true &&
    guard.can$('Doc_Update', docId).value === true &&
    (!createsPage || guard.can$('Workspace_CreateDoc').value === true)
  );
}

export async function authorizeButtonActions(
  services: SourceServices,
  docId: string,
  actions: readonly Action[]
) {
  const { docs, guard } = services;
  if (!docs.list.nonTrashDocsIds$.value.includes(docId)) return false;
  const createsPage = actions.some(action => action.kind === 'pageAction');
  const [canEdit, canCreate] = await Promise.all([
    guard.can('Doc_Update', docId),
    createsPage ? guard.can('Workspace_CreateDoc') : true,
  ]);
  return (
    canEdit &&
    canCreate &&
    hasLiveButtonPermissions(services, docId, createsPage)
  );
}
