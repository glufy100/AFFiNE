# Native database dynamic editing

The canonical cell is identified by the source document, native database block ID, row block ID and property ID. A linked view, native database-backed Gantt and chart edit that cell in the original database. No linked block stores a second copy of its values. A captured property edit validates the live database, row membership, column ID and type, expected raw value, writer identity and typed data. A delayed linked-view event must also pass new read and update permission checks on both pages. Native database title/rich-text edits retain the original Text and change only the changed range; concurrent changes reject a stale capture.

The native database write-policy lookup uses an auxiliary map in the original source Y.Doc. Stable property identity is the tuple (database block, row, column) within that source document. The ordinary writer is the native database; an alias identity can include the destination document and its block ID. No policy map is created by reads. The native DataSource and low-level updateCell reject a write from another representation; bulk cell writes, native row/column removal, protected property changes, MCP direct edits and native status buttons reject affected policy values.

**Do not enable a database authority checkbox yet.** This is internal policy preparation, not a claim that database authority is fully implemented. No user-facing flow creates the policy map. Ordinary bidirectional native database edits remain available.

Before exposing source-of-truth selection for database fields:

- Route native table, Kanban, gallery and mobile/detail cell read-only states through a row/property policy so users see the lock before attempting an edit. Represent each actual view/placement distinctly.
- Cover direct Text edits, native title cells, property option operations and rich-text formatting with a typed policy mutation contract. Start exclusive mode with immutable scalar fields only.
- Introduce a generic model/store mutation policy hook for deleting or moving a protected row, its database or an ancestor; changing children, converting a block, paste replacement and full document history restoration must not bypass the authority. Preserve duplicate/import semantics and allow intentional authority release before destructive editing.
- Do not assume Store.undo() is the only undo path: paragraph/list/code/rich-text controls use the shared HistoryExtension UndoManager directly, page history restoration uses another UndoManager, and MCP session/group undo use separate managers. Enforce on the underlying history transaction path with clear rejection and a safe recovery mechanism; a policy record outside the native value must survive value replacement without allowing history to change the authoritative data.
- Add explicit permission-checked MCP authority inspection and transfer that do not disclose the owning page's ID to a source-only reader. Handle orphaned owners by letting the canonical source owner reclaim authority. Add collaboration and offline conflict tests.
- Native simple tables and synchronized text/list blocks still need corresponding stable row/cell or block/property adapters and their own protected mutation/undo hooks. Existing linked behavior is not full exclusive editing.

This staging avoids shipping a checkbox that appears enforced but can be bypassed through a native editor/history path.
