# Native pinned database relation picker

In the editable full Spreadsheet view of a local workspace, choose **Link a
database**. Select an authorized source page and its native database, then
choose the actual rows and supported scalar columns (number, date, progress,
checkbox) in the desired order. Row/column selection order is explicit and
stable, not the database's later display order. Optional headers occupy the
first row. The destination can be specified as a starting cell (the picker
calculates the rectangle) or an exact rectangle of matching dimensions.

**Preview relation** revalidates source read permission and displays a sample
of up to six columns and eight rows, the entire destination rectangle, and its
dimensions. The preview does not modify either document. **Create relation**
rechecks the still-current source model, row/column identities, destination
read/update permission, source read permission, and target occupancy before a
single destination metadata transaction. No source values are written to the
destination document. Existing values, checkboxes, authority markers, linked
ranges or merged cells cannot be overwritten. Bounds are 500 selected rows,
256 selected columns, 32 links and 50,000 linked cells per sheet. Existing cell
formatting does not count as a value. A read-only source can be linked; later
write-through remains subject to the source's own permissions.

Changing the source, selections, header or destination after preview requires
a new preview. Permission revocation, source edits and concurrent destination
changes invalidate previews; closing or switching pages releases live source
handles. The picker lists only page titles following fresh read authorization.
Direct MCP link creation and the native picker share pinned-source and
occupied-destination validation. The existing projected read/write adapter
handles live values and typed writes, so this is not a second data store.

The picker is limited to the local full Spreadsheet interface; no compact
canvas picker or server/shared creation is exposed by this UI. It creates new
relations, not arbitrary destructive overwrites or automatic deletion of
existing links. Local spreadsheet undo can reverse the interactive metadata
creation under the existing history rules.
