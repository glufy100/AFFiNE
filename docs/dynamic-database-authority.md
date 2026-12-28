# Native database dynamic editing

The canonical cell is identified by the source document, native database block ID, row block ID and property ID. A linked view, native database-backed Gantt and chart edit that cell in the original database. No linked block stores a second copy of its values. A captured property edit validates the live database, row membership, column ID and type, expected raw value, writer identity and typed data. A delayed linked-view event must also pass new read and update permission checks on both pages. Native database title/rich-text edits retain the original Text and change only the changed range; concurrent changes reject a stale capture.

The native database write-policy lookup uses an auxiliary map in the original source Y.Doc. Stable property identity is the tuple (database block, row, column) within that source document. The ordinary writer is the native database; an alias identity can include the destination document and its block ID. No policy map is created by reads. The native DataSource and low-level updateCell reject a write from another representation; bulk cell writes, native row/column removal, protected property changes, MCP direct edits and native status buttons reject affected policy values.

## Scalar authority foundations (internal, not yet user-facing)

Only immutable number, date, progress and checkbox properties are eligible for the internal assignment API. Assignment changes metadata, not the value itself. The canonical source model can release an orphaned authority without needing the former destination.

- An opt-in StoreMutationPolicy runs before generic add/update/delete/move transactions, protecting the canonical database/row tree, including ancestors. A same-parent reorder is allowed. Generic cells/columns replacement, removal of protected children, and arbitrary update callbacks are rejected while authority is active. Malformed metadata fails closed for structural operations.
- Native data-view row-level readonly signals react to metadata changes. The native property editor, CellBase setters, text parsing, table editing, clipboard cut/paste, drag-to-fill and paired calendar edits consult the cell policy before mutation. Column deletion/type controls consult the column policy.
- The underlying HistoryExtension undo manager is guarded, including direct calls from rich-text controls. Generic transformer replacement and the page-history restore path are guarded.
- The local MCP session/group undo preflight is guarded, and rollback-dependent batches are refused on documents with active locks.
- Rejection of history is deliberately conservative: it applies to the whole protected document, because per-Yjs-operation authorization has not been implemented. Release authority before undo/restore. Ordinary documents without this metadata behave as before.

No normal UI or MCP command creates authority metadata for a native database yet. This avoids presenting a checkbox that cannot be enforced consistently. Bidirectional database writes remain available.

## Remaining gates before enabling database source-of-truth selection

- Distinct identity for each native view/placement and permission-checked inspection/transfer/release controls, including canonical source recovery. Restrict exposure to supported scalar properties and never expose an unauthorized destination page ID.
- Native doc-info property controls, page-level deletion/restore paths outside the local Store, remote/older-client and offline collaboration conflict handling. This policy is a local editing invariant, not a permissions system, server-side CRDT filter, or a defense against arbitrary JavaScript/Yjs writes.
- Verify source deletion, moving a protected ancestor and duplicate/import/restore scenarios through the real application and supported clients. Decide whether document-wide undo restrictions are acceptable or need finer-grained safe history.
- Native simple tables and synchronized text/list blocks need stable row/cell or block/property adapters and protected mutation/undo hooks. Mutable rich-text and option operations should not claim exclusive editing before their typed mutation contracts exist.

A future phase can expose the checked authority selector after these gates. Native database-backed Gantt/chart edits already write through to the original typed properties in shared mode.
