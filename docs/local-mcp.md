# Use AFFiNE Desktop with Codex

Local MCP connects an AI client to an open workspace in the Community and Classic desktop editions. It starts off. You choose which workspace the client can see and whether it can make changes. Web and mobile clients do not host the local connection.

## Compatibility change for spreadsheet and layout writes

`batch_spreadsheet` and `layout_canvas` now preview by default, like `batch_blocks` and `batch_canvas`. Older calls that omit `preview` will return a plan without applying it, even with a revision. Update clients to use two calls.

1. Send the proposed arguments without `preview`. Inspect the result and save its `revision`.
2. Repeat those arguments with `preview: false` and `expectedRevision` set to that revision. Only a response with `preview: false` confirms application.

A missing revision returns `REVISION_REQUIRED`. An obsolete one returns `REVISION_CONFLICT`. Both leave the document untouched. Request a fresh preview and check it again before retrying. Permissions have not changed.

## Connect on a Mac

1. Open a workspace in AFFiNE. For a first test, choose one with sample notes.
2. Open **Settings → Workspace → Integrations → Local MCP**. Check the workspace name. Turn on **Read and search** and leave the other switches off.
3. Choose **Copy command**. Paste the command into Terminal and press Return. This registers `affine-local` in Codex once for this workspace. Skip this step if you already registered the same workspace and app location.
4. Keep that tab open. Restart Codex after installing or upgrading the bridge. Start a conversation and ask “Use affine-local to find my meeting notes. Return only the titles.”
5. To connect another workspace, open it in a separate AFFiNE tab, enable **Read and search** there and use **Copy for another workspace**. Run that workspace’s command once. Give the client the connection name to use in your request.

You can connect up to eight different workspaces. Only one tab can host a given workspace. AFFiNE saves the switches separately for each workspace, server and account in this desktop profile. On launch it reopens the enabled workspaces and reconnects with their last permissions. A new workspace starts disabled. If you upgrade from a version that did not save access, enable it once and check your switches.

To stop access now and on future launches, turn off **Read and search** in that workspace. This also clears its write permissions. Closing the tab ends the current session but keeps the saved choice.

## Start a request in the right workspace

1. Call `workspace_status` with `{}`. Compare the workspace ID and name with the intended destination. Check the granted permissions and sync state (`local`, `pending`, `synced` or `error`). A disabled connection cannot answer calls. Check the switches in AFFiNE if the bridge is offline.
2. Call `discover_tools` with `{}` to list the available tools by domain. Try `{"domain":"canvas"}` or `{"domain":"charts"}` for descriptions, input schemas and examples. Replace the sample IDs with the IDs returned by this connection.
3. For an exact title, call `doc_search` with `{"query":"MCP trial","match":"title"}`. Use `match: "id"` for an exact ID. For searches and links, check `hasMore` and pass `nextOffset` as the next `offset` until it is null. A scanned chunk can contain no matches. Use `results` for the items returned and `scanned` to see how much was checked.

The command uses the Codex and Node executables bundled with ChatGPT on Mac when available. Otherwise install the Codex CLI and Node.js 22 or later. To configure Codex manually, choose **Copy config.toml** and add the section once to `~/.codex/config.toml`. For clients that use `mcpServers` and stdio, choose **Copy JSON**.

## Search and audit with Dot

Only **Read and search** is required. Ask Dot to check `workspace_status` first. The optional `workspaceId` is an assertion about this connection. A different ID returns `WORKSPACE_MISMATCH`. Connect to another authorized workspace separately. Open `discover_tools` with `{"domain":"notes"}` for schemas and examples.

### Find a value and its evidence

Try “Find every mention of 192.0.2.1 in the Lab folder, including drawings and tables. Show the sources and dates. Leave everything unchanged.”

1. Get the folder ID from `list_folder` and optional tag ID from `list_organization`. Replace the sample IDs below.
2. Run `doc_search`. This example compares the entire value, ignoring case and surrounding whitespace.

```json
{
  "query": "192.0.2.1",
  "match": "exact",
  "folderId": "F",
  "tagId": "T",
  "types": ["database", "cell", "shape", "connector"],
  "limit": 10
}
```

3. Use `match: "text"` (default) for a substring in a longer paragraph. Omit `types` to include all six types, including `title` and `note`. Use `docId` for one document. Folder and tag filters intersect, and folders include descendants. The title and ID modes still compare exact page metadata.
4. Read each hit's `snippet`, `type`, `location`, page title, `docId` and relative AFFiNE `link`. Depending on the hit, use `blockId`, `rowId`, `columnId`, `property`, `cell` or `elementId` to inspect the origin. A page can now appear more than once. Note substring matches include up to eight `occurrences` per block. If `moreOccurrences` is true, inspect the whole block. Compare the source text and dates yourself. The page's optional `updatedAt` describes its last edit, not the date of the claim.
5. For a known sheet or text attachment, use `search_data` with `{"docId":"D","query":"Budget"}`. Add `"exact":true` for whole values. Both searches inspect raw formulas and calculated cells. Only `search_data` opens text attachments, at most four per call, up to 8 MiB each.

Keep all filters unchanged and pass `nextOffset` back as `offset` while `hasMore` is true, even after an empty response. Treat this number as an opaque cursor. Restart from the beginning after an edit or a permissions change. There is no cross-page snapshot. The tool reads current document data to include recent edits and structured fields the text index cannot reliably match. A global search returns 10 hits by default (up to 100), visiting at most 200 candidate pages or about 12 seconds per call. Narrow `types` on `SEARCH_LIMIT` (100,000 inspected fields on one page).

### Inspect references and duplicate records

Try “Audit the Lab folder. Compare IP addresses within each routing domain. Show both records, ignore the shared test address, and suggest fixes without editing.”

Call `audit_document` with exactly one target. Use `{"docId":"D"}` for one page, `{"folderId":"F"}` for a folder tree or `{"scope":"workspace"}` for the connected workspace. An empty request cannot silently expand to every page. Add `tagId` to narrow the selection. Only a single-page audit accepts `expectedRevision`.

```json
{
  "folderId": "F",
  "duplicates": [
    {
      "kind": "ipv4",
      "field": "IP",
      "groupBy": ["Network"],
      "ignore": ["192.0.2.254"]
    }
  ]
}
```

- Replace `IP` and `Network` with unique property names or first-row headings in your data. Use up to four grouping fields, such as routing domain and VLAN together. The same field names allow comparisons across pages. IP rules require an explicit group. No network is inferred from an address. The ignore list applies to the whole rule.
- Use `{"kind":"value","field":"Asset ID"}` for exact, case-sensitive identifiers. Grouping is optional for this rule. Only original rows are compared. Missing or ambiguous headings, blank groups, malformed IPv4 addresses and excluded values do not count. Inspect `checked` in rule order. Zero comparisons do not establish uniqueness.
- Inspect `findings` for severity, code, location, revision, evidence and suggested action. A repeated value identifies the previous record in `evidence.previous`. `SOURCE_INACCESSIBLE` means the source could not be verified. Check workspace access and sync before suggesting repairs. `BROKEN_REFERENCE` and `BROKEN_VIEW` indicate a malformed reference, a readable target in the trash or a verified missing or incompatible object. Ordinary reciprocal mentions do not count as spreadsheet cycles.
- An audit returns up to 200 findings by default. Set `limit` to 1–100 for smaller batches and follow `nextOffset`. Each call checks the full selected scope so comparisons cross page boundaries. On `AUDIT_LIMIT`, narrow the scope. Limits include 200 readable pages, 12 seconds, 1,000 range edges, 100,000 row checks and 10,000 findings. Separate audits cannot compare records across their boundaries.

Search and audit never repair a document. Review the evidence and obtain a fresh preview for any separate edit.

## Choose what the client can do

Turn on only the permissions needed for the task. The tool list changes as you change permissions. Restart the client if it keeps showing the old list. AFFiNE checks access again when a tool runs. The switches cannot grant rights your workspace account lacks.

| Switch          | Examples                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Read and search | Find pages, inspect blocks, read files, calculate cells, export data and view recent changes.                                 |
| Allow creation  | Add pages, blocks, attachments, databases, rows, charts, folders and drawings.                                                |
| Allow editing   | Change existing blocks, fill cells, import spreadsheets, edit properties, move items and style shapes.                        |
| Allow removal   | Trash or restore a page. Remove a block, property, row, drawing or shortcut. These individual removals bypass the page trash. |

Creating a page and filling its spreadsheet requires both creation and editing. A client with creation alone can add text to an existing page. Check the page before retrying an interrupted write.

## Try it on a sample page

Enable creation and editing. Send these requests one at a time in Codex.

1. “Use affine-local. Create a page called **MCP trial**. Add a heading **Quarterly results**, a two-column section and a task **Review costs**.”
2. “In the spreadsheet of that same page, put Month, Sales and Costs in A1:C1. Fill A2:C3 with January, 12, 20 and February, 14, 16. In D2 and D3 calculate sales minus costs using formulas.”
3. “Insert a line chart in the note. Link X to A2:A3 and use two Y series named Sales and Costs from B2:B3 and C2:C3. Also add a standalone bar chart with January 12 and February 14.”
4. “Change B2 from 12 to 79. Read back D2 and compare both charts.” D2 should be 59. January sales should be 79 on the linked chart and 12 on the standalone chart.
5. “Export the linked chart as PNG and A1:D3 as CSV.” Binary exports are returned to the client as base64. Tell the client where to save them if it can write files.

For a scatter plot, specify an X and a Y range for **each** series. A spreadsheet range can run down a column or across a row. To chart a table or database, ask the client to list chart sources first and choose the category and measure from the same page.

## Edit several note blocks together

Ask the client to “Preview changing the heading to **Ready**, checking the review task and collapsing the details. Wait for me before applying the changes.” Enable editing. Use `list_blocks` to get the IDs and exact text of the existing blocks on one page. Pass one operation per block to `batch_blocks`.

```json
{
  "docId": "page-id",
  "preview": true,
  "operations": [
    {
      "blockId": "heading-id",
      "expectedText": "Draft",
      "text": "Ready",
      "format": { "kind": "h2", "bold": true }
    },
    { "blockId": "task-id", "expectedText": "Review", "checked": true },
    { "blockId": "toggle-id", "expectedText": "Details", "collapsed": true }
  ]
}
```

1. Check the returned `before`, `after` and optional `format` for every block. Omitting `preview` also previews the batch. A preview makes no changes and does not enter history.
2. To apply, send the same operations with `preview: false` and set `expectedRevision` to the preview’s `revision`. A stale page, mismatched text, invalid format, locked ancestor or repeated block ID rejects the entire batch. Refresh `list_blocks` and preview again after a conflict.
3. To undo, call `undo_change` with that page’s `docId` and the returned `changeId`. The usual undo rules apply. All three write permissions must be enabled, the session must be active and the page must be unchanged since the batch. `list_history` shows whether a change is still eligible.

A batch accepts up to 100 existing paragraphs, list items and code blocks. Replace code as text. For paragraphs and lists, `format` follows `format_block` and applies to the resulting text. The optional `start` and `end` are UTF-16 offsets with an exclusive end. Use `checked` on tasks and `collapsed` on toggles. Database rows use the database tools.

## Coordinate changes across pages with Dot

In the connected workspace, ask Dot to preview the note and spreadsheet changes together. Use `discover_tools` with `{"domain":"workspace"}` to see `batch_documents`. Preview requires the same permissions as applying the changes. Each tool keeps its existing operation format.

For example, replace the sample IDs with those from `list_blocks` and `read_spreadsheet`. Send this to `batch_documents`.

```json
{
  "batches": [
    {
      "operationId": "update-heading",
      "docId": "note-id",
      "tool": "batch_blocks",
      "operations": [
        { "blockId": "heading-id", "expectedText": "Draft", "text": "Ready" }
      ]
    },
    {
      "operationId": "update-status",
      "docId": "sheet-id",
      "tool": "batch_spreadsheet",
      "operations": [
        {
          "kind": "cells",
          "cells": [{ "cell": "B2", "expected": "Draft", "value": "Ready" }]
        }
      ]
    }
  ]
}
```

1. Check `results` by `operationId` and `pages` by `docId`. Preview is the default. Keep the original values and the plan for recovery. To change a diagram too, include a `batch_canvas` entry with its own operation ID. Combine changes for the same tool on the same page in one entry. Use up to 16 entries across eight pages, including linked sources.
2. After reviewing the preview, copy each page’s `revision` to `expectedRevision` **inside every matching entry**. Copy the returned `sources` array unchanged to the top level for read-only dependencies. Set `preview` to `false` at the top level. Submit the same operations. A changed page or source requires a new preview. A link must point directly to the original range.
3. Check each page’s status and new revision. For a change that wrote data, keep `changeId` and `undoDocId`. To revert the changed pages together in this session, call `undo_change` with `{"docId":"<undoDocId>","changeId":"<changeId>"}`. This requires all three write permissions. A later edit to any changed page expires the whole undo. Undo history is temporary and limited to eight eligible changes.

### Recover from an interrupted batch

Each page has its own Yjs transaction. Sync can expose intermediate edits. A failure during application triggers a reverse-order rollback of changes that are still safe and permitted to undo.

- `BATCH_ROLLED_BACK` means the attempted changes were reverted or no edit was made. Re-read revisions before retrying. Reverting content advances the document’s revision.
- For `PARTIAL_COMMIT` or `PARTIAL_UNDO`, inspect `pages` and the associated `operationIds`. Check `recovery_required` pages first. For an interrupted undo, `unchanged` pages still need review because their original edits may remain. Compare the current blocks, cells and diagram elements with the saved preview and page history. Preserve subsequent edits. Preview only the outstanding corrections with fresh revisions.
- If the application exits or a reply is lost, the outcome may be unknown. Read every affected page again before taking action. Never replay a creation or deletion blindly. No recovery journal is stored on disk.

## Arrange and export an Edgeless diagram

Ask Codex to draw two rectangles, add icons, set the font to 18 px and use dashed borders. Then ask for a connector labelled **Sync** with arrows at both ends. Use **no arrows** for a plain line. For precise placement, specify attachment points as fractions of the bounding box. For example, `[1, 0.5]` is the middle of the right edge. Waypoints are absolute canvas coordinates. Use straight or orthogonal connectors with waypoints. An empty list returns to automatic routing.

For a diagram created in one undoable step, call `batch_canvas` with this preview. The keys identify new elements within the batch. Use a unique key per operation. Up to 150 shape and connector operations can be submitted together.

```json
{
  "docId": "diagram-id",
  "preview": true,
  "operations": [
    {
      "kind": "shape",
      "shape": "rect",
      "key": "a",
      "text": "LAN",
      "bounds": { "x": 0, "y": 0, "width": 150, "height": 80 }
    },
    {
      "kind": "shape",
      "shape": "rect",
      "key": "b",
      "text": "WAN",
      "bounds": { "x": 300, "y": 0, "width": 150, "height": 80 }
    },
    {
      "kind": "connector",
      "key": "ab",
      "from": "a",
      "to": "b",
      "label": "Link"
    }
  ]
}
```

Check the proposed routes and collisions. Send the same operations with `preview: false` and the preview's `revision` as `expectedRevision`. An invalid batch leaves the page unchanged. Use `list_history` and `undo_change` to undo the whole batch while it is eligible.

### Edit an existing diagram in one batch

Call `list_canvas` on the target page. Keep its `revision` and the `elementId` of each item. For example, this preview moves an existing shape, creates a new one, redirects an existing connector and removes an unused shape.

```json
{
  "docId": "diagram-id",
  "preview": true,
  "operations": [
    {
      "kind": "update_shape",
      "elementId": "router-id",
      "text": "Gateway",
      "bounds": { "x": 20, "y": 50, "width": 150, "height": 80 }
    },
    {
      "kind": "shape",
      "key": "lan",
      "shape": "ellipse",
      "text": "LAN",
      "bounds": { "x": 350, "y": 50, "width": 145, "height": 80 }
    },
    {
      "kind": "update_connector",
      "elementId": "connection-id",
      "from": "router-id",
      "to": "lan",
      "label": "IPv4",
      "arrows": "both",
      "waypoints": []
    },
    { "kind": "delete", "elementId": "unused-shape-id" }
  ]
}
```

Replace the example IDs with the IDs from your page. An endpoint can be an existing shape ID or a temporary shape key from anywhere in this batch. Keys must be unique. Combine changes to the same element in one operation. Unspecified style properties stay unchanged. Set `waypoints` to an empty list to clear old bends.

Each action needs its corresponding creation, editing or removal grant, including during preview. Only unlocked, ungrouped shapes and connectors can be changed this way. To remove a connected shape, explicitly delete or redirect every attached link in the same batch. A remaining link causes `IN_USE`. An unknown ID, a stale revision or a missing grant rejects the whole batch. Re-read the page on conflict, then preview again and apply with the new revision. A successful batch uses one undo item.

### Grid, guides and exact placement

Open **Grid and snapping** beside the zoom controls in Edgeless. In a narrow window, expand the zoom toolbar first. Keep adaptive dots, choose dots or lines with a spacing of 4–256 canvas units, or hide the background. At low zoom the display skips some grid lines. The underlying step stays the same.

- Toggle the grid, object edges and centers, and guides separately. Enter X for a vertical guide or Y for a horizontal guide. Clear the number to remove that guide. Connector endpoints keep their own anchors. For a moving shape, a matching object edge or center wins over equal spacing, a fixed guide and the grid, in that order.
- Select an unlocked, ungrouped shape and open **Position and size** on its toolbar. Enter X, Y, width, height or rotation in degrees. Press Enter to apply. **Lock proportions** couples width and height and keeps the corner handles. Arrow keys move the selection by one canvas unit, Shift plus an arrow by ten. Use the existing alignment menu for multiple objects.
- Settings are local to the workspace and page on this device. They do not change another person's view. Dot uses explicit coordinates and spacing, independent of the current viewport.

Use `list_canvas` for element IDs. For example, preview an equal horizontal distribution with `layout_canvas`.

```json
{
  "docId": "diagram-id",
  "mode": "distribute",
  "elementIds": ["left-id", "middle-id", "right-id"],
  "direction": "right"
}
```

| Mode         | Options                                                                                                        |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| `inspect`    | Report the whole diagram without moving anything.                                                              |
| `align`      | Set `edge` to `left`, `centerX`, `right`, `top`, `centerY` or `bottom`.                                        |
| `distribute` | Use `right` or `down`. Omit `gap` for equal spacing across three or more shapes, or set a gap of 16–800 units. |
| `resolve`    | Move overlapping selected shapes right or down past stationary obstacles. Check the remaining collisions.      |
| `grid`       | Set `gridStep` to an integer from 4 to 256. Align the visible top-left bounds to the nearest grid point.       |
| `arrange`    | Lay out selected shapes by connectivity.                                                                       |

Explicit movement modes require `elementIds`. For compatibility, omitting both `mode` and `elementIds` arranges all eligible shapes. Check `positions`, `movedIds`, `routes` and `after`. Apply with `preview: false` and `expectedRevision` from the preview. A change returns a `changeId` for `undo_change` with the same `docId` under the usual undo permissions. For exact coordinates, dimensions and rotation, use `batch_canvas` with an operation such as `{"kind":"update_shape","elementId":"shape-id","bounds":{"x":20,"y":40,"width":120,"height":60},"rotate":30}`. New shapes also accept `rotate`.

### Arrange and export

For an existing diagram, call `layout_canvas` with `preview: true`. Compare the before and after reports for overlapping shapes, crossing lines and intersections involving labels. The layout recalculates anchors and waypoints on affected unlocked links. Set `reroute: false` to retain manual routes. Locked or grouped shapes stay fixed. These checks approximate text bounds, shapes and curved paths. Inspect the final image for remaining overlaps.

Call `export_canvas` with `{"docId":"diagram-id","format":"png","imageOnly":true}` for a visible PNG preview and metadata. The page can be closed. Omit `imageOnly` to also receive a base64 file in the requested format (`png` or `svg`). Specify `bounds` in canvas coordinates for a crop, or reduce `scale` for a large drawing. The returned `area` uses canvas coordinates. The PNG preview fits within 1,280 pixels on its longest side. Large PNG files scale down to fit the memory and message limits while keeping the requested area. The response includes the actual dimensions and `previewSize`.

For an editable file, use `{"docId":"diagram-id","format":"svg"}`. Shapes, curves, labels, strokes, frames, note text and charts remain vector objects. The separate MCP preview is a PNG. The SVG contains no embedded image and reports `embeddedRaster: false`. Bitmap originals appear as labelled placeholders with a `BITMAP_PLACEHOLDER` warning. Choose PNG to include supported local bitmap attachments. Up to 12 images of 4 MiB each are read per export. Check `warningCount` and `warnings` for unavailable images, missing endpoints and simplified blocks. Rich notes, tables, floating sheets and handwriting may differ from the editor.

On `CANVAS_TIMEOUT`, check `workspace_status` and retry with `imageOnly: true` or a smaller area. On `REVISION_CONFLICT`, refresh `list_canvas` and retry. A crop sets the visible area. Partially intersecting objects may still contain text outside the viewport.

### Export linked database views

Ask the client to “Export the full Edgeless page as SVG and check the warnings.” The source page can be closed. The next export reads the current database, applies the view’s filter and sort order, and draws a table, list, gallery or dashboard. A narrow table can switch to labelled records. PNG and SVG use the same layout. Changing the source updates subsequent exports. Files already saved remain snapshots.

The same renderer also draws synced paragraphs, lists, code and simple tables, dashboards backed by tables or spreadsheets, and the visible title of action buttons (without executing actions or exposing their configuration). In both Note and Edgeless, click the linked widget header to select it; double-click the enclosing note first in Edgeless. Inputs, filters and buttons remain interactive.

The current workspace must permit reading both pages. If the source is missing, in the trash, inaccessible or still loading after 2.5 seconds, the view shows an availability message with `LINKED_SOURCE_UNAVAILABLE`. If permissions or source data change during rendering, retry the export after checking access.

For large reports, check `warnings`. Record views show up to 100 rows and 1,000 cells. Dashboards aggregate the filtered rows and display up to 12 widgets and 50 groups per chart, combining any remaining ring segments. `LINKED_VIEW_TRUNCATED` marks shortened views. Sources above 100 properties or 100,000 row-property pairs show a size summary with `LINKED_SOURCE_LIMIT`. Use a smaller area for canvases with more than 16 external source pages.

## Know what changed since your previous visit

Use `list_document_changes` to compare the current **content revisions** of pages, including edits made in the regular AFFiNE editor, the local MCP, and synced updates that have arrived locally. This is distinct from `list_history`, which retains recent MCP actions and undo information during a session.

1. Call `list_document_changes` without a checkpoint. Collect the returned `checkpoint.entries`, following every `nextOffset` (up to 30 candidate pages per call). The initial scan is a baseline, not an assertion that all documents were edited.
2. Keep the checkpoint in your own client: `{"workspaceId":"W","entries":[{"docId":"D","revision":"..."}]}`. It contains only IDs and revision fingerprints, not document content. A checkpoint can cover up to 2,000 entries. No background history or cross-session storage is created by AFFiNE.
3. On the next visit, pass that saved checkpoint in `checkpoint` and follow offsets. Read only entries in `results`: `changed` means the content revision differs; `newlyObserved` means the previous baseline did not contain a readable revision. The latter does not necessarily mean a new document was created.
4. Build a fresh checkpoint from the returned pages once the scan is complete. Use the same workspace and scope, and restart a scan if the workspace's document list changes while paging.

The tool loads authorized page revisions locally but does not return their bodies. It never reports old IDs that are now inaccessible or trashed. Missing/unloaded pages are not evidence of deletion. It is a bounded comparison of present content, not a complete event log, attribution of authors, or a guarantee that a remote change has finished synchronizing. A folder, tag, or single page can be used to narrow the scan.

## Generate a network practical report/template

`create_report_template` prepares a reusable report on a **new page** with editable native notes, a topology of shapes and connectors in Endless, and an addressing sheet in Tableur. Creation and editing grants are required. For example:

```json
{
  "title": "TP — VLAN et routage",
  "locale": "fr",
  "asTemplate": true,
  "equipment": [
    { "key": "sw", "name": "SW1", "address": "192.0.2.1/24", "role": "Switch" },
    { "key": "pc", "name": "PC1", "address": "192.0.2.2/24" }
  ],
  "links": [{ "from": "sw", "to": "pc", "label": "Ethernet" }],
  "preview": true
}
```

Review the headings, cells and diagram operations in the preview. To create, submit the same plan with `preview:false` and the returned `expectedPlan`. Set `asTemplate:false` for an ordinary report rather than a reusable native template. The default section prompts deliberately do not invent measurements, network configurations, commands or test results. Omit equipment to receive two labeled placeholders (without invented IP addresses); provide a list of equipment and connections for a specific topology. The diagram names are linked to the equipment-name cells of the addressing sheet, and a template duplicate retargets the links to its own sheet. Other diagram properties and addressing columns are independently editable. Reuse an existing saved report template with the native `use_template` tool.

## Connect data across pages

1. Ask Codex to find the **Sales data** page and the **Dashboard** page in the same workspace. You need read permission on the source. Keep creation and editing enabled for the following steps.
2. Ask it to create a line chart in the Dashboard spreadsheet with the **Sales data** sheet as its source. Use X **A2:A12**, Sales **B2:B12** and Cost **C2:C12**. The source object in `create_chart` uses `kind: "sheet"` and `sourceDocId`. For scatter plots each series can specify its own X range.
3. Ask it to use `reference_chart` with that same chart ID in the Dashboard note and on its canvas. Change B2 on Sales data and check the three views. A standalone chart retains its own data.
4. Ask Codex to link a matching empty rectangle to the source sheet via `batch_spreadsheet`. To link a native database, select the database ID and column IDs returned by `list_chart_sources` instead of a source range. Reserve enough destination rows for the records and the header. Each link has a fixed destination size. Edit the original data to update all views. Formulas such as `=SUM(B2:B12)` can use the projected cells.

Linked cells are read-only through the direct local MCP cell-write APIs. In the interactive editor, a linked literal spreadsheet cell can write through to its authorized original unless another representation owns exclusive authority. Formula results and database projections stay read-only. See [Dynamic spreadsheet representations](dynamic-sheet-authority.md). Use `unlink` with the exact destination range to remove a link. The destination stores the reference. The client resolves values while it has access to the source page. A missing source displays `#REF!`. Link directly to the original range to avoid chains. One sheet can hold up to 32 linked ranges totalling 50,000 cells.

### Write through one linked representation or select its source of truth

Ordinary `write_cells` and `batch_spreadsheet` target the original sheet: they do not write through linked ranges, and they reject a cell if another representation owns exclusive authority. To edit a direct linked **literal** or a bound native shape or connector label through its actual representation, use these explicit tools.

```json
{
  "docId": "destination-page",
  "representation": { "kind": "spreadsheet", "cell": "C3" },
  "action": "select_authority",
  "preview": true
}
```

Call `change_cell_representation` with the example above. Use `{"kind":"shape","elementId":"shape-id"}` or `{"kind":"connector","elementId":"connector-id"}` to select an actual previously bound label; use `{"kind":"spreadsheet","cell":"C3","view":"canvas-grid"}` for a placed embedded sheet (otherwise view defaults to the normal spreadsheet).

- `inspect_cell_representation` with the same document and representation returns the canonical cell and value, with `authority` equal to `shared`, `selected`, or `other`. Its writeability indicator is advisory: previews verify current edit access.
- `select_authority` transfers exclusive editing to this verified representation. `release_authority` restores shared editing from the selected representation or original sheet. `write` with a literal `value` changes the canonical cell only; other views remain synchronized, and ordinary source writes cannot override another representation's authority.
- To apply the preview, keep its operation unchanged and set `preview:false`, `expectedRevision` to the returned `revision`, `expectedSourceRevision` to the returned `sourceRevision`, and `expectedSourceDocId` to the returned `sourceDocId`. Both pages must remain readable, editable, and unchanged. Preview never mutates either page.
- If returned, save `changeId` and `undoDocId`: undo uses the canonical source ID, validates the two original revisions and both pages' permissions, and refuses after an intervening edit. All three write grants are required by `undo_change`.

This adapter is limited to the normal/embedded sheet, direct single-cell sheet range links and actual bound shapes/connectors. Formula results, native database projections, overlapping or multi-hop links, missing sources or locked/covered cells, invalid validation values, and arbitrary writer IDs cannot be edited with it. Connector property representations additionally support `property:"strokeWidth"` and `property:"stroke"` (omitting it preserves the label behavior). Chart definitions/settings and linked batch writes are not supported by this adapter. There is no claim of server-side exclusive locking against older clients or concurrent offline edits.

### Share the chart itself across pages

To keep the same series, colors, type, axes and data in several places, keep one original chart. Use `list_charts` on its page to get its ID. Call `reference_chart` on the destination page in the same workspace.

```json
{
  "docId": "destination-id",
  "sourceDocId": "original-page-id",
  "chartId": "chart:key",
  "placement": "note"
}
```

Repeat with `canvas` or `spreadsheet` as the placement. Cross-page placement requires creation and editing enabled and permission to update both pages. AFFiNE marks the original as referenced. Edit the original to update all placements. A referenced chart definition remains read-only in other placements; a range-based chart Data tab can edit the authorized literal source cells when authority permits. The original can contain its own values or get its data from another page. To give each chart independent styling while sharing only the cells, use the sheet source in `create_chart` instead.

Use `list_charts` to inspect the original definition and placements. The MCP refuses to remove an original still in use. Remove dependent placements and the destination's shared reference before removing the original. If the source is inaccessible, check permission on the original and its data page.

### Schedule views

Create a linked view with layout `gantt`, `calendar` or `kanban`. Choose a native database, page table or populated spreadsheet as source using the same existing source conventions. Use `ganttFields` when header/property names do not match the default task fields. The views use live source values, not a static diagram. See [the scheduling guide](dynamic-schedules.md) for fields, calculations, editing and limitations.

## Preview and check spreadsheet edits

Ask Codex to preview a batch that resizes a column, merges a heading, hides rows with sales below 50, requires numeric input and highlights values above 100. For example, this is the input to `batch_spreadsheet` after replacing the document ID.

```json
{
  "docId": "dashboard-id",
  "preview": true,
  "operations": [
    { "kind": "resize", "axis": "column", "at": "B1", "pixels": 180 },
    { "kind": "merge", "range": "A1:C1" },
    {
      "kind": "rule",
      "rule": {
        "kind": "filter",
        "range": "B3:B12",
        "operator": "greater",
        "value": "49"
      }
    },
    {
      "kind": "rule",
      "rule": { "kind": "validation", "range": "B3:B12", "operator": "number" }
    },
    {
      "kind": "rule",
      "rule": {
        "kind": "format",
        "range": "B3:B12",
        "operator": "greater",
        "value": "100",
        "background": "#aaffcc"
      }
    }
  ]
}
```

To apply it, send the same operations with `preview: false` and the returned revision as `expectedRevision`. If the page changed, read it again before retrying. The batch validates all operations before writing. Use **Clear filters** in the sheet to restore hidden rows. `read_spreadsheet` returns the rule IDs for `removeRule`. Ask for `audit_document` to check the page for broken links, formula errors, missing connector endpoints or charts with no points. Use `list_history` and `undo_change` to undo an eligible batch.

## Handle errors and clean up

Read `structuredContent.error` on a failed call. Text-only clients can parse the JSON error from the text content. Check the code, message and field when present. For page edits, pass the latest page `revision` as `expectedRevision` when supported. On `REVISION_CONFLICT`, read the current page and make a fresh preview before applying changes.

| Code              | What to check                                                          |
| ----------------- | ---------------------------------------------------------------------- |
| `CELL_INVALID`    | Use a valid cell address such as B2.                                   |
| `CELL_LOCKED`     | Check protection and merged ranges. Edit the anchor of a merged range. |
| `CELL_LINKED`     | Edit the source. The projection is read-only.                          |
| `CELL_VALIDATION` | Check the value against the rule on the destination.                   |
| `IN_USE`          | Inspect dependent items before removing the target.                    |

Use `audit_document` to inspect findings before changing a broken reference. To remove an unused tag or manual collection, enable removal and call `delete_tag` or `delete_collection` with its `tagId` or `collectionId` and its exact `expectedName`. Check for active uses, shortcuts and filters first. These workspace changes cannot be undone through page history.

## More workflows

| Task         | What to ask the client to do                                                                                                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Notes        | Find a page, inspect its blocks, insert headings, quotes, code, lists, toggles, tasks and columns. Move a block, change text formatting, add a URL or mention another page. Reuse a template.                                                                                    |
| Organization | Find incoming and outgoing links. Create and rename tags, collections and folders. Mark a favorite, add a page to a collection or move a shortcut. Removing a shortcut leaves the page intact.                                                                                   |
| Spreadsheet  | Read raw and calculated values, add checkboxes, insert rows or columns and adjust references. Filter a rectangle to preview matches. Sort literal rows in place, excluding headers and formulas. Deleting a referenced cell range can be refused to protect formulas and charts. |
| Charts       | Create a chart in a note, on the canvas or in the sheet. Adjust the palette, legend, grid, axes, reference line or labels. Export as PNG or SVG.                                                                                                                                 |
| Databases    | Create a table, add typed properties and options, update rows and select multiple values. Link to a row from a rich-text property. Create a linked view, synced block or dashboard. Row links are mentions, without relational calculations.                                     |
| Edgeless     | Create shapes, frames and notes. Connect elements, draw a freehand path, move, resize, rotate, align, group and ungroup unlocked shapes.                                                                                                                                         |
| Attachments  | Attach an image or file, search UTF-8 text files and spreadsheet formulas, read an image or preview a PDF page. Page numbering starts at 1. PDF previews are images without OCR.                                                                                                 |
| Buttons      | Create or edit an action button. With creation and editing enabled, run it once or schedule a limited number of repeats. List and cancel schedules. The tab must stay open.                                                                                                      |

On a **synced workspace**, five additional tools can list, add, resolve or reopen comments and inspect or change public-link sharing. Sending a comment, changing its status or changing sharing requires confirmation in AFFiNE. Check the page and the proposed action before confirming. Normal sync applies to edits in a synced workspace.

## Import and export limits

- **Sheets.** Read or write up to 5,000 cells per call. Each raw or calculated value in a read is limited to 1,000 characters, with a truncation flag. Import CSV at a chosen cell, or export up to 10,000 cells as semicolon-separated calculated values. Review untrusted input before importing formulas.
- **Excel.** Import the first or a named XLSX sheet, up to 10,000 explicit cells. Export a range of up to 5,000 cells. Transfers use values, including cached formula results when available. Formatting, macros and live Excel formulas do not round-trip.
- **Documents.** Import Markdown headings, lists, tasks, quotes and fenced code, or append DOCX paragraph text. Importing a PDF attaches the file. Markdown, DOCX and PDF exports focus on note text. They do not reproduce the original layout or a full drawing.
- **Files.** Attachments and binary document transfers have a 2 MiB input limit. Split large inputs first. For paginated reads, follow `nextOffset` until it is null, even when a search page has no matches.

## Check changes and disconnect

Ask “List recent MCP changes. Which can still be undone?” The history shows up to 50 actions from this session. Up to eight eligible content changes can be held for undo. A subsequent change to the same page, including a synced edit, invalidates the previous undo. Ask to undo a specific change by ID while all three change permissions are enabled. For a trashed document use restore instead.

Turning off a change permission expires pending undo operations and cancels schedules. Disconnecting also clears the history. Closing the settings panel alone keeps the connection active. Session credentials, undo history and schedules do not carry over to the next launch. To revoke consent permanently, turn off **Read and search** in each connected workspace.

To remove the default registration, run `codex mcp remove affine-local`. For additional connections use the name from the copied command. If Codex is missing from your PATH, use the executable shown in **Copy command**.

The bridge uses standard input and output and a private local socket or named pipe. It opens no network port. Trust only clients and processes you allow to run under your computer account. Your AI client may send retrieved content to its provider.

## Desktop and server connections

The desktop bridge exposes up to 99 tools in a local workspace or 104 in a synced workspace, depending on permissions. It works without installing a server update.

The separate server MCP endpoint has its own authentication, access rules and deployment. The extended server offers 13 read tools covering document lists, search, note text, blocks, canvas, charts, chart sources, attachment metadata, database rows, sheet ranges, sheet search, CSV and Markdown. It reads stored workspace data. It does not provide the desktop editing and automation suite. Installing the Mac app does not upgrade a remote server.

### Typed shape properties

`bind_shape_property` works exactly like `bind_connector_property`, with properties `fillColor`, `strokeColor` (strict #RRGGBB), and `strokeWidth` (1–16). A valid linked fill is visible even when the authored fill was off; invalid/unavailable values restore authored fallback. Use `{kind:"shape",elementId:"S",property:"fillColor"}` with the cell representation inspect/change tool; omit `property` to address the original label. Static updates/presets cannot overwrite a bound property. Source-authorized list and SVG/PNG show effective values, portable components retain authored fallback only. Shape position and size are independent.

### Synchronized group references

Use `inspect_canvas_group` with the source page and native group ID to verify a bounded topology. `place_canvas_group_instance` accepts the destination page, source page, group ID and local bounds; preview by default. Apply with `preview:false`, `expectedRevision` and `expectedSourceRevision` from the preview. Creation and editing grants on the destination plus source read permission are required. The placed native block stores only the reference and independent geometry, not a copy of the source. `inspect_canvas_group_instance` with the placed block ID opens its actual permitted source and returns eligible group counts/revisions. The first version supports read-only groups made of shapes/internal connectors (no nested instance recursion) and does not expose their dynamic private labels/styles as a cached projection. A detached SVG/PNG contains a labeled reference placeholder; portable interchange omits instance content. Same-page duplicate retargets the instance to the duplicated group, external references remain linked. Editing the canonical definition or source cells still uses their existing tools.

### Editing actual group members from an instance

`list_canvas_group_members` takes the actual placed instance block ID. It returns only the named definition's member IDs, authored fields, eligible native edit fields and bound field names, never cached live cell contents. `change_canvas_group_member` takes that instance ID, member ID and `change:{field:"label"|"fillColor"|"strokeColor"|"strokeWidth"|"filled"|"bounds",value:...}`. Preview first; apply using both document revisions and `expectedSourceDocId`. Both pages need update access. Source geometry preview reports the requested bounds; apply performs native text-size normalization and validates prospective group extent/edges, so the resulting bounds can differ or be refused. Authored plain labels and eligible styles are edited in the original definition, not copied into instances.

For an actually bound member field, `inspect_canvas_group_linked_cell` resolves its canonical sheet (only the requested binding); `change_canvas_group_linked_cell` previews a literal string write. Example: `{docId:"D",blockId:"I",memberId:"S",field:"label",value:"Router",preview:true}`. Apply with all three revisions (`expectedRevision`, `expectedSourceRevision`, `expectedSheetRevision`) plus the returned definition/sheet IDs (`expectedSourceDocId`, `expectedSheetDocId`). All three pages must remain readable and editable. Shared literal cell only: existing exclusive authority, formula, linked range, merged, locked, checkbox or invalid typed/style value is rejected. It never changes authority, native authored fallback, or destination data. Recovery/transfer of any selected authority must use the canonical source tools. No generic multi-document undo snapshot is created.

### Native source-only text/table locks (local workspaces)

`inspect_native_source_lock` uses the actual document, `representation:{kind:"native"|"linked",blockId:"B"}` and `field:{kind:"text"}` or `field:{kind:"cell",rowId:"R",columnId:"C"}`. No text payload is read into the response. `change_native_source_lock` previews `locked:true|false`; apply with both expected page revisions and `expectedSourceDocId`. Both pages must remain editable and the original native text/cell identity must still exist. This lock keeps the original source editable and all aliases read-only; never designates an arbitrary alias as exclusive owner. For an actual linked plain paragraph only, set `owner:"representation"` to select that specific eligible alias when shared or release its own authority. Other aliases cannot take over or release it; the original can always recover. Inspection exposes only `linked-source`, `aliasSelected`, eligibility and capability flags, not the owner ID. No text payload is written by this tool. Native generic text edits respect that owner. `list_native_source_locks` lists canonical stable IDs for native recovery. Release directly on the original after an alias disappears. Tools are local-only and hidden in synced workspace discovery. Native text edits use existing note tools.

### Native task checked authority (local workspaces)

`inspect_todo_representation` accepts the actual representation document and `{kind:"native",blockId:"T"}` or `{kind:"linked",blockId:"L"}`. The linked block must reference the original native list item in synced-text mode. It returns the checked boolean, canonical source document/block IDs, revisions and masked authority state (shared/selected/other); raw owner identities are never returned. `change_todo_representation` accepts the same target and `action:"write"|"select_authority"|"release_authority"`, with `checked:true|false` only for writes. Preview by default; apply with both revisions and `expectedSourceDocId`. Both original and alias need edit permission. Native source may recover another owner's lock; alias only releases its own. `list_todo_authorities` and `recover_todo_authority` expose masked source-side recovery for a real native list whose linked owner disappeared. Apply recovery with expected source revision; checked/text are unchanged. All these tools are local-only and hidden from synced workspace discovery. Text/rich-text and simple-table exclusive editing still have separate limitations.

### Pinned scalar database relations

A spreadsheet `batch_spreadsheet` link may specify an explicitly ordered `rowIds` array and `columns` array from `read_database`: `{kind:"link",range:"A1:B3",sourceDocId:"source",databaseId:"DB",rowIds:["R2","R1"],columns:["C1","C2"]}`. Native database only, unique existing IDs, up to 500 rows, scalar number/date/progress/checkbox columns. The rectangle width is the column count and height is the row count plus one header (unless `header:false`). Reordering rows or inserting an unrelated row never shifts the pinned projection. Missing source cells stay missing, not fallback positional neighbors; formulas propagate the reference error. Generic spreadsheet writes and batches remain read-only for these projected cells. In local workspaces use the dedicated `inspect_pinned_database_cell` / `change_pinned_database_cell` tools for an actual nonheader destination cell and a verified `view:'sheet'|'canvas-grid'` or existing direct local chart Data placement (`chart-block:<blockId>`, `chart:sheet:chart:<key>`, `chart:canvas:chart:<key>`). Chart must actually show the pinned cell; forged, external or referenced chart hops are rejected. A real same-sheet Gantt/Calendar/Kanban placement uses `view:"schedule:<docId>:<blockId>"`; only its mapped visible scalar start/deadline/date, numeric duration (integer 0–3650) or progress (0–100) is supported. For MCP, explicitly map the scheduling fields and use one pinned relation with direct literal sheet cells (no formula or additional relation dependencies); this prevents access through ambient UI projections. Cross-document schedule-to-sheet chains and invisible rows are not writable. Inspection returns the actual row/column IDs, typed scalar and masked database authority. The change tool previews `write` / `select_authority` / `release_authority`, accepts the exact typed number/date epoch milliseconds/progress/checkbox or nullable number/date, and applies only with both page revisions and `expectedSourceDocId`. The native database owns the value and authority. If an exclusive placement disappears, use the canonical database recovery tool; the lock is never silently transferred. Ordinary positional database links remain compatible. Same-page duplication remaps stable IDs without duplicating projected cell data.

### Native database scalar authority (local workspaces)

`read_database` returns real database/row/column and native view IDs. `inspect_database_representation` takes `docId` (the representation document), `rowId`, `columnId` and an actual representation: `{kind:"native-view",databaseId:"DB",viewId:"V"}`, `{kind:"row-detail",databaseId:"DB"}`, `{kind:"linked-view",blockId:"L"}` or `{kind:"chart",blockId:"C"}`. It returns the canonical typed scalar and masked authority state (shared/selected/other), never an unrelated owner identity. Actual native views, eligible linked layouts and table-mode database charts are checked; dashboard aggregates and inaccessible or unmapped rows/properties are excluded. `change_database_representation` accepts the same target plus `action:"write"|"select_authority"|"release_authority"` and a typed number/date epoch milliseconds/progress/checkbox value (null only where permitted) for writes. Preview by default; apply with `preview:false`, `expectedRevision`, `expectedSourceRevision` and `expectedSourceDocId`. Edit permission on both documents is required. Generic service writes cannot impersonate a selected representation.

`list_database_authorities` lists canonical source-side lock records by stable row/column IDs and eligibility, masking all owner identities. `recover_database_authority` releases a selected existing source lock (including an orphan whose row, property or linked placement disappeared), preview first then apply with the source `expectedRevision`. This never changes the value and does not grant authority to an arbitrary writer. Database scalar authority MCP tools are local-workspace-only; synchronized workspaces continue to use normal shared editing, pending compatible server policy. These guarded writes do not create generic MCP undo snapshots.

### Experimental connector styling

`bind_connector_property` links an unlocked native connector’s `strokeWidth` (literal number 1–16) or `stroke` (six-digit hexadecimal color) to a readable spreadsheet cell. Preview with `{docId:"diagram",elementId:"wire",property:"strokeWidth",action:"link",sourceDocId:"inventory",cell:"B2"}`; apply using `preview:false` and the returned destination/source revisions as `expectedRevision` / `expectedSourceRevision`. If replacing an existing binding whose source differs, also send `expectedPreviousSourceRevision`. Unlink uses the existing source and both revisions; release or transfer any exclusive authority first. Invalid or inaccessible values render the original authored style. The property’s canonical write and authority use the explicit cell representation tool, not static connector updates. List and visual exports expose effective authorized styles; portable components retain authored fallback styles only. Binding changes are not automatically undoable across source pages; preview again to change or unlink.

`connect_elements`, `update_connector` and connector operations in `batch_canvas` accept optional `cornerRadius` (0–128 canvas units, orthogonal routes), `lineStyle` (solid/dash/dot), `startStyle` and `endStyle` (None/Arrow/Circle/Diamond/Triangle), and `labelDistance` (0–1 along the route). Existing settings remain unchanged when fields are omitted. Use an empty `waypoints` array to restore automatic routing. The selected connector toolbar also exposes corner radius, dotted line, route reset and internal orthogonal segment handles.

### Experimental grouping, diagram components and ink

- `group_canvas`: combine unlocked root shapes, text, brush strokes, connectors or nested root groups. Existing IDs and connections are retained. Rename or lock/unlock a root group with `style_canvas_element` (`text`, `locked`); translate a root group using `move_canvas_element` with its existing width/height. Group moves refuse unsupported or locked members and connectors attached outside the group; group resizing and collapsed containers are not implemented.
- `list_canvas_presets` takes an optional query. Use a returned `id` as `preset` in shape creation, styling or batch shape operations. The native shape palette also has a categorized Diagram library. Presets are editable native shapes, not a third-party stencil pack.
- `export_canvas_component` takes explicit element IDs or groups and an optional destination `origin:[x,y]`. Returns `affine-component-v1` with new temporary keys, editable operations and warnings. Only native shapes/internal links are reconstructed. Other members, foreign references, live-source values and external links are not included. Preview the operations using `batch_canvas`, then apply with the expected revision. Optional `drawio:true` provides uncompressed Draw.io XML; `parse_drawio_canvas` converts basic uncompressed XML to the same operations, with warnings. No full Draw.io model fidelity or compressed imports are claimed.
- `draw_path` accepts `pen:pen|pencil|fountain|marker` and an optional pressure array (one normalized value per point). Native pen menu offers these styles. Hold Shift before beginning an eraser drag to cut ungrouped, unrotated brush strokes; locked/unsupported strokes are untouched. Partial erasure is sampled and bounded. Existing highlighter remains separate.
- `bind_canvas_label` links an unlocked shape, connector, group or frame to a cell of a readable page in the active workspace. Example: `{docId:"diagram",elementId:"shape",action:"link",sourceDocId:"inventory",cell:"A2",prefix:"IP "}`. Preview by default, apply with `preview:false` and the current expected revision. `action:"unlink"` restores the static label. Values are authorized projections and are not stored in the destination. Literal write-through is available via the explicit cell-representation adapter. Before unlinking or rebinding the cell, release/transfer exclusive authority; if the previous source is unreadable, AFFiNE refuses to change its binding because it cannot verify that authority. The original source sheet can reclaim authority when the owner is unavailable. Bound labels must be explicitly unlinked before MCP deletion, group/frame rename or changing their static text; use the representation adapter to edit the visible value. New cross-page bindings are not included in generic single-page undo (which could orphan a later exclusive owner); use another preview to rebind. This covers a single sheet cell, not arbitrary fields or direct database rows.
- Connectors also accept `jumpRadius` (0–32); optional bridges are bounded and apply to proper polyline crossings, not Bézier curves. The toolbar exposes the bridge toggle.
- `export_canvas` in SVG format may opt in to `embedImages:true` for compatible local PNG/JPEG/WebP bitmaps. Total embedded data is bounded; placeholders remain for oversized/unavailable images. Other elements remain vector, and `embeddedRaster` reports whether a bitmap is actually included.
