# Native-only exclusive editing for synced text and simple tables

Local workspaces can explicitly make the **original native source** the only
editable placement for the text of a paragraph, list or code block, or for an
individual cell in a native simple table. This differs from literal sheet,
database scalar and todo-checked authority: for text and simple-table cells, a
linked placement **cannot** designate itself as the exclusive writer. The
projection lock control explicitly says that the original is the only editable
source. The original stays editable; all authorized projections display the
current source value in read-only mode.

Use the lock control beside a synchronized text/cell field to restrict it to its
original. Release the lock from the synchronized view or from the lock control
shown on the original rich-text field/cell. Native recovery remains possible if
the linked view was removed. The lock uses source-side metadata keyed by native
block ID or stable table row/column IDs, never cell position or a copied value.
Transfer between aliases is deliberately not offered for this type. Native text
formatting and editing remain ordinary source operations.

The synced block, Gantt/calendar/Kanban simple-table adapter and chart Data
editor all use the same captured cell/text adapter. Chart edits now check fresh
placement authorization as well as stable native identity and expected value,
including when no lock exists. A source-only selection made during a pending
edit prevents that edit. Other table cells in the same source remain editable.
The current MCP exposes native text edits, not independent projected text/table
edits; direct native-source edits remain allowed. MCP tools now inspect/change/list
native source-only locks with actual representation identity, paired revisions,
local permissions and no text contents in their responses.

Protected structures and source page trash/deletion/history restore require
releasing the lock first; locked row/column deletion is blocked, and native
source editing is not. Copies do not inherit these source authority records.
As with the other authority types, the policy is local to the supported app
and MCP mutation paths, not protection against arbitrary direct Yjs writes or
server-side collaboration. Full arbitrary-alias exclusive editing for native
rich text and tables remains future work because the original text editor and
native structural operations require a shared text mutation policy.
