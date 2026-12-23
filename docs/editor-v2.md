# Editor V2 · Linked data

V2 keeps [columns and foldable sections](editor-v1.md) and adds live references between notes in the same workspace. Choose [Editor V2](https://github.com/glufy100/AFFiNE/tree/feat/editor-v2) for the editor or [the combined edition](https://github.com/glufy100/AFFiNE/tree/feat/spreadsheet-editor-v2) to include spreadsheets and charts.

## Show one database on several pages

1. Open a note called **Inventory**. Type `/database`, choose **Table View** and name the database **Machines**. Add rows such as **Debian** and **Alpine**.
2. Open another note called **Dashboard**. Type `/linkeddb` and choose **Linked database**.
3. Pick **Inventory** from the page list, then **Machines**. Use **This page** to reference a database in the current note instead.
4. Choose **Table**, **List** or **Gallery**. Enter **Debian** in **Filter rows**. Only this view is filtered. Use **Sort** to change the title order without moving rows in the source.
5. Rename a row, then use the arrow next to the page title to open the original. The updated row is there. Clear the filter to add a row.

You can also start with `/listview` or `/gallery`. To place a second view below an existing database, use the **…** menu next to the database title and choose **Add linked list view** or **Add linked gallery view**.

A linked view shares the underlying rows, including titles, text, numbers, dates, links, checkboxes and existing select options. Change the database structure and create new options in the original. Other property types appear as read-only values. Filters and view settings are saved with the linked view and visible to other readers of that note. A filter does not restrict access to the underlying data.

## Reuse a block without copying it

1. Write a paragraph, heading, list item or code block, or create a simple table in the source note.
2. In another note, type `/sync` and choose **Synced block**. Pick the page and the block. The picker can search long lists.
3. Edit the text, tick a to-do item or update a table cell. The original and other linked copies use the same content. A text link covers one block. It does not include nested children.
4. Use **Change source** to point the link elsewhere. **Cancel** keeps the previous source. **Remove link** removes just this reference.

The commands also work inside a [column](editor-v1.md). In Edgeless, open a note on the canvas to access its content.

## Sharing and installation

Readers need access to the source page. Editing requires both a writable destination and permission to update the original. Public previews do not load linked content. If the source disappears, restore it or choose another block. Copying the link into a different workspace does not transfer its contents.

Use a V2 client on each device that edits these notes. Back up your workspace before switching editions. Desktop builds share the internal app channel. After all required checks pass, look for `editor-v2-` or `spreadsheet-editor-v2-` in [Releases](https://github.com/glufy100/AFFiNE/releases). On an Apple Silicon Mac, select `AFFiNE-macOS-arm64.dmg` in the matching release.
