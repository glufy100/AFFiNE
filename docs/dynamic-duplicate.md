# Duplicating dynamic documents

The Duplicate and New from template operations share the same document-copy pipeline. A copied page owns its own locally stored values. A reference to a source in another document intentionally remains a reference to that other document; its access permissions continue to apply.

- Linked notes, linked tables, dashboards and Gantt/calendar/Kanban views targeting a block in the original page are redirected to the corresponding block in the copy. Database property identifiers and explicit task IDs remain unchanged, so column mappings, formulas and task dependencies keep their meaning.
- For a schedule backed by a native database without explicit task IDs, row identifiers are remapped. Dependency tokens referencing those fallback row IDs are updated in the copy. Ambiguous mappings from multiple schedule views are not guessed.
- Spreadsheet cell ranges, formulas, chart definitions and chart placements are copied. A stored sheet/chart reference that explicitly names the original page is redirected to the copy; external document references remain external.
- Shape and connector cell bindings follow the copied native canvas element. Their data source is redirected only if it was the original document's sheet. The binding is resolved against the particular imported surface, not a default surface that happens to share the destination root during copy.
- Source-of-truth authority belongs to the original instance. Spreadsheet authority markers and native database authority are not inherited by the newly copied page. Ordinary data values remain independent with their original contents.
- Buttons targeting local database blocks or rows are redirected to their corresponding copied blocks. A dangling local view is shown as unlinked rather than silently retaining edit access to the original.
- No data from an external source is read or materialized merely because a reference is copied.

## Regression coverage

- `duplicate-references.spec.ts`: old/new block identities, local/external references, canvas primitive key remaps, exact fallback dependency tokens.
- `spreadsheet-storage.spec.ts`: local shape/connector and database links, external bindings, formulas, chart references, authority cleanup.
- `gantt.spec.ts`: create an independent database with two immediate activations, edit duration, reload, duplicate, change the copy to seven days and verify the original remains three.
- `duplicate-dynamic.spec.ts`: duplicate the demo containing a spreadsheet-linked canvas shape and linked budget. Edit the copy's February value and budget cost; verify the original remains unchanged.

The seven focused unit tests and both Chromium duplicate scenarios passed against the integrated stable web build on 28 December 2026. Both WebKit duplicate scenarios also passed: the welcome budget test uses keyboard Tab to commit the number field because Playwright's programmatic blur did not commit it in the first WebKit run. The browser tests use local demo data and do not access personal user notes.
