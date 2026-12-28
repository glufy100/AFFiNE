type Input = { value: string; isConnected: boolean };
type Draft = { identity: string; canonical: string; pending: boolean };
const drafts = new WeakMap<Input, Draft>();

/** Sync a projected field without resetting a draft while permission is reloaded. */
export function syncLiveInput(input: Input, identity: string, value: string) {
  let draft = drafts.get(input);
  const changed = !draft || draft.identity !== identity;
  if (!draft || changed) {
    draft = { identity, canonical: value, pending: false };
    drafts.set(input, draft);
  }
  if (!draft.pending) {
    draft.canonical = value;
    if (input.value !== value) input.value = value;
  }
  return changed;
}

/** Coalesce input events while authorizing the current source, never write a
 * later draft to a replaced object. The callback is synchronous after auth. */
export async function commitLiveInput(
  input: Input,
  identity: string,
  authorize: () => Promise<boolean>,
  write: (before: string, value: string) => boolean,
  conflict: () => void,
  readCurrent?: () => string | undefined
) {
  const draft = drafts.get(input);
  if (!draft || draft.identity !== identity || draft.pending) return;
  const isCurrent = () => input.isConnected && drafts.get(input) === draft;
  if (draft.canonical === input.value) return;
  draft.pending = true;
  let ok = false;
  let fresh: string | undefined;
  try {
    if ((await authorize()) && isCurrent()) {
      const next = input.value;
      ok = write(draft.canonical, next);
      if (ok) draft.canonical = next;
      else fresh = readCurrent?.();
    }
  } catch {
    ok = false;
  } finally {
    draft.pending = false;
    if (!ok && isCurrent()) {
      // Do not resurrect a cached source value after a failed permission check.
      if (fresh === undefined) {
        drafts.delete(input);
        input.value = '';
      } else {
        draft.canonical = fresh;
        input.value = fresh;
      }
      conflict();
    }
  }
}
