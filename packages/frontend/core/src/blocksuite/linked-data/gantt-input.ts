// Track an input's draft by DOM identity rather than by Lit render closures.
// Source transactions on other rows must not replace a user's in-progress edit.
type DraftInput = { value: string };
type Draft = {
  identity: string;
  raw: string;
  shown: string;
  before: string;
  dirty: boolean;
  pending: boolean;
  version: number;
};
const drafts = new WeakMap<DraftInput, Draft>();

export function syncScheduleInput(
  input: DraftInput,
  identity: string,
  raw: string,
  shown: string
) {
  let draft = drafts.get(input);
  const changed = !draft || draft.identity !== identity;
  if (!draft || changed) {
    draft = {
      identity,
      raw,
      shown,
      before: raw,
      dirty: false,
      pending: false,
      version: 0,
    };
    drafts.set(input, draft);
  } else {
    draft.raw = raw;
    draft.shown = shown;
  }
  if (!draft.dirty && !draft.pending && input.value !== shown)
    input.value = shown;
  return changed;
}

export function markScheduleInput(input: DraftInput) {
  const draft = drafts.get(input);
  if (!draft) return;
  if (!draft.dirty) draft.before = draft.raw;
  draft.dirty = true;
  draft.version++;
}

export function cancelScheduleInput(input: DraftInput) {
  const draft = drafts.get(input);
  if (!draft || draft.pending) return;
  draft.dirty = false;
  draft.version++;
  input.value = draft.shown;
}

export function blurScheduleInput(input: DraftInput) {
  const draft = drafts.get(input);
  if (draft && !draft.pending && input.value === draft.shown)
    cancelScheduleInput(input);
}

export async function commitScheduleInput(
  input: DraftInput,
  identity: string,
  allowed: boolean,
  write: (before: string, value: string) => unknown | Promise<unknown>,
  conflict: () => void,
  clearOnRejected = false
) {
  const draft = drafts.get(input);
  if (!draft || draft.identity !== identity || draft.pending) return false;
  if (!draft.dirty && input.value === draft.shown) return true;
  if (!draft.dirty) markScheduleInput(input);
  if (!allowed || draft.raw !== draft.before) {
    cancelScheduleInput(input);
    if (!allowed && clearOnRejected) {
      drafts.delete(input);
      input.value = '';
    }
    conflict();
    return false;
  }
  const before = draft.before;
  const value = input.value;
  const version = draft.version;
  draft.pending = true;
  let success = false;
  try {
    success = (await write(before, value)) !== false;
  } catch {
    success = false;
  } finally {
    if (drafts.get(input) === draft) {
      draft.pending = false;
      // A second edit or mapping/source change while awaiting authorization
      // must never be overwritten by the earlier operation's completion.
      if (draft.version === version) {
        draft.dirty = false;
        if (!success && clearOnRejected) {
          // Authorization may have been revoked while committing. Do not
          // restore stale source text, even if the input is still mounted.
          drafts.delete(input);
          input.value = '';
        } else if (!success || draft.raw !== before) input.value = draft.shown;
        if (!success) conflict();
      }
    }
  }
  return success;
}
