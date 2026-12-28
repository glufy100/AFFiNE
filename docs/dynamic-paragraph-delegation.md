# Local plain-paragraph delegated source authority

The native-only lock for synchronized text and simple tables remains available.
A plain paragraph (type text, no children, no marks or embeds, direct child of
a note or column, not foldable) can select one actual linked placement as its
exclusive text editor. The owner is the destination document and linked block
identity, not the visible label; the canonical content remains the original
Y.Text. Other projections and the original inline editor cannot write it.
Release from the selected placement or the original recovery control (even
if the placement was removed).

The local Store and native Text/InlineEditor paths check the exact Y.Text
identity before writes. Structural changes to protected sources, property
replacement, and undo/restore are guarded. Source selection and changes use
fresh authorization and exact expected state, with no copying of text.
This does not grant a remote CRDT security guarantee, protect arbitrary raw Yjs
updates, or extend full alias ownership to rich text / lists / code / table cells.
Local-only original locks for those supported text/cell projections are unchanged.
