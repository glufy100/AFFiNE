export type AuthorityDraft = {
  rowId: string;
  columnId: string;
  writer: string;
  before: string | undefined;
};

/** Keep a user's unsubmitted selection on unrelated transactions. If its
 * field, representational choice or owner changed, require a new choice. */
export function authorityDialogSelection(
  rowId: string,
  columnId: string,
  owner: string | undefined,
  choices: readonly string[],
  draft?: AuthorityDraft
) {
  const ownerVisible = choices.includes(owner ?? '');
  let writer = ownerVisible ? (owner ?? '') : '';
  let conflicted = false;
  if (draft) {
    const sameField = draft.rowId === rowId && draft.columnId === columnId;
    const available = choices.includes(draft.writer);
    if (sameField && available) writer = draft.writer;
    conflicted = !sameField || !available || owner !== draft.before;
  }
  return {
    writer,
    conflicted,
    ownerVisible,
    expected: draft ? draft.before : owner,
  };
}
