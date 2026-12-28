# Native database dynamic editing

The canonical cell is identified by the source document, native database block ID, row block ID and property ID. A linked view, native database-backed Gantt and chart edit that cell in the original database. No linked block stores a second copy of its values. A captured property edit validates the live database, row membership, column ID and type, expected raw value, writer identity and typed data. A delayed linked-view event must also pass new read and update permission checks on both pages. Native database title/rich-text edits retain the original Text and change only the changed range; concurrent changes reject a stale capture.

The native database write-policy lookup uses an auxiliary map in the original source Y.Doc. Stable property identity is the tuple (database block, row, column) within that source document. The ordinary writer is the native database; an alias identity can include the destination document and its block ID. No policy map is created by reads. The native DataSource and low-level updateCell reject a write from another representation; bulk cell writes, native row/column removal, protected property changes, MCP direct edits and native status buttons reject affected policy values.

## Local scalar source-of-truth editing

Only immutable number, date, progress and checkbox properties are eligible. Every native database view has a stable writer identity (source document, database block, native view ID); row details have a separate writer identity. Note and Endless renderings of the same native block and view retain the same logical identity. Linked list/gallery/table, Gantt and chart have the destination document/block identity. Scalar edits use the original database values. A checked authority explicitly selects one representation, not a duplicate value; unchecking it restores shared editing. The canonical source database menu opens a per-row, per-property choice of shared editing, a native view, or row details, including recovery if the selected destination was removed or can no longer be reached. No raw destination IDs are shown.

Authority selection is **local workspace only**. Synced workspaces retain their existing shared editing and lifecycle semantics. A future compatible server/cooperative-client policy, including offline conflicting operations and permission-only deletion, is required before allowing remote selection. This policy is not a permission boundary, server CRDT filter, or defense against arbitrary JavaScript/Yjs writes. Unsupported mutable text, title, selection options, rich text, simple tables, and synchronized blocks do not present this scalar selector.

- Assignment changes metadata, not the value. The captured metadata compare-and-set rejects a stale transfer after asynchronous permission checks. Both source and destination permissions and stable identities are revalidated.
- An opt-in StoreMutationPolicy runs before generic add/update/delete/move transactions, protecting the canonical database/row tree, including ancestors. Same-parent reorder is allowed. Generic cells/columns replacement, removal of protected children, and arbitrary update callbacks are rejected while authority is active. Malformed metadata fails closed for structural operations.
- Native data-view row-level readonly signals react to metadata changes. Property editor, CellBase setters, text parsing, table editing, clipboard cut/paste, drag-to-fill, paired calendar edits and row-detail controls consult the relevant writer identity. Column deletion/type controls consult the column policy.
- The underlying HistoryExtension undo manager is guarded, including direct calls from rich-text controls. Generic transformer replacement and page-history restore paths are guarded.
- MCP session/group undo preflight is guarded; rollback-dependent batches are refused on documents with active locks. A direct MCP update does not impersonate a native or linked writer.
- Local page trash and permanent deletion load the source document with bounded timeout, revalidate access, and reject if authority remains. Other documents retain normal lifecycle behavior. Source recovery is the explicit way to release a selected authority. History rejection remains deliberately document-wide because per-Yjs-operation authorization has not been implemented.

Linked title typing uses a per-mounted-view, row-keyed serialized draft and does not overwrite a concurrent canonical edit. The visible local-save status remains pending until the actual storage worker acknowledges the source document write. Reload before the confirmed status is not a browser durability guarantee. The mobile persistence test waits for this event, not a timed sleep.

Local UI acceptance tests should cover selecting an alias, writing through, persisted metadata, native source transfer, another explicit transfer, source page deletion rejection and orphaned recovery after removing the alias. Run ordinary local-first trash/restore/delete regressions as well. The model tests cover scalar writer transfer/reclaim, stale permission and metadata snapshots, native view identity/deletion, typed write-through, malformed/structural history protections. Native mobile code paths still require browser/wrapper/physical-device testing.

## Remaining gates

- Dedicated authority controls for MCP and finer-grained safe history; synchronized server semantics and collaboration/offline conflict testing.
- Native simple tables and synchronized text/list blocks need protected typed mutation/undo hooks for _exclusive authority_; their shared write-through is separate. Mutable rich text/option fields should not claim exclusive editing before their contracts are safe.
- Workspace-wide removal and arbitrary old-client/API modifications are outside the local per-document policy.

The implementation intentionally does not claim all AFFiNE blocks have an exclusive selector.
