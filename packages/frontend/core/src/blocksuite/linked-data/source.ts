import type { DocsService } from '@affine/core/modules/doc';
import type { GuardService } from '@affine/core/modules/permissions';
import type { Store } from '@blocksuite/affine/store';
import {
  combineLatest,
  distinctUntilChanged,
  map,
  Observable,
  of,
  startWith,
  switchMap,
} from 'rxjs';

export type SourceServices = { docs: DocsService; guard: GuardService };
export type Access =
  | { status: 'loading' | 'unavailable' }
  | { status: 'ready'; store: Store; editable: boolean; title: string };

function openPage(docs: DocsService, id: string) {
  return new Observable<Store>(subscriber => {
    const ref = docs.open(id);
    const stopPriority = ref.doc.addPriorityLoad(10);
    ref.doc
      .waitForSyncReady()
      .then(() => {
        if (!subscriber.closed) subscriber.next(ref.doc.blockSuiteDoc);
      })
      .catch((error: unknown) => subscriber.error(error));
    return () => {
      stopPriority();
      ref.release();
    };
  });
}

// Keep only the selected source open. A page switch, removal or permission
// change must also stop pending loads from publishing their result.
export function observeSource(
  { docs, guard }: SourceServices,
  id: string
): Observable<Access> {
  const read = guard.can$('Doc_Read', id);
  const write = guard.can$('Doc_Update', id);
  guard.revalidateCan('Doc_Read', id);
  guard.revalidateCan('Doc_Update', id);
  return combineLatest([read, docs.list.doc$(id)]).pipe(
    switchMap(([canRead, record]) => {
      if (canRead === undefined) return of<Access>({ status: 'loading' });
      if (!canRead || !record) return of<Access>({ status: 'unavailable' });
      return record.trash$.pipe(
        distinctUntilChanged(),
        switchMap(trash => {
          if (trash) return of<Access>({ status: 'unavailable' });
          return combineLatest([openPage(docs, id), write, record.title$]).pipe(
            map(([store, canWrite, title]): Access => ({
              status: 'ready',
              store,
              title,
              editable: canWrite === true,
            })),
            startWith<Access>({ status: 'loading' })
          );
        })
      );
    })
  );
}

/** Check the source and destination after any asynchronous permission reload.
 * The caller must also revalidate the original block/row/property identity. */
export async function authorizeSourceEdit(
  { docs, guard }: SourceServices,
  ids: Iterable<string>,
  current: () => boolean
) {
  const targets = [...new Set(ids)];
  if (!current()) return false;
  try {
    for (const id of targets) {
      if (!docs.list.nonTrashDocsIds$.value.includes(id)) return false;
      if (
        !(await guard.can('Doc_Read', id)) ||
        !(await guard.can('Doc_Update', id))
      )
        return false;
    }
    return (
      current() &&
      targets.every(
        id =>
          docs.list.nonTrashDocsIds$.value.includes(id) &&
          guard.can$('Doc_Read', id).value === true &&
          guard.can$('Doc_Update', id).value === true
      )
    );
  } catch {
    return false;
  }
}
