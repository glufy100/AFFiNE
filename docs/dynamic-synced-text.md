# Native synced text, tasks and simple tables

The existing `affine:linked-data` block in synced mode references the original
paragraph, list, code block or simple table. The destination only stores the
source reference; it does not keep a copy of the content. Native and projected
editors use the same source block, and table cells are identified by stable
row and column IDs (not display position). Gantt, Calendar and Kanban views
of a simple table now use the same guarded native cell adapter.

Typing into a synced text or table field remains live. Edits during a pending
permission check are coalesced; before the write, the destination and source
must still be editable, the native block and Y.Text must still have their
captured identities, and the expected original value must still match. The
adapter patches only the changed text range, retaining marks on untouched
characters, and preserves native undo boundaries. Checking a synced todo
updates the original list's checked property after equivalent permission,
identity and expected-value validation. In local workspaces the checked property
can additionally select one source-of-truth representation; this policy does not
create an independent copy of the task. See dynamic-todo-authority.md.

If a source changes concurrently, an authorized editor can refresh the latest
value without overwriting it. A failed authorization discards the pending
edit and does not restore cached source text. Native block replacement or
switching the selected source invalidates old edits, even if they had exactly
the same visible value. Unavailable source behavior remains unchanged.

Source-exclusive locks remain intentionally unavailable for text and simple-table values (apart from the separate local todo checked property): native
rich-text/inline editing, structural split/merge, paste, row/column actions,
undo, and remote mutations need comprehensive coverage before an exclusive
writer can be guaranteed. This is a plain-text projection, not a complete
rich-text editor; formatting of selected content and list/tree structure are
still managed in the native source editor. Cross-document local permission
checks are not a server-wide security boundary. Native source content remains
editable normally.
