# Native Gantt, calendar and Kanban

Insert **Gantt**, **Calendar** or **Kanban** in a note or choose the corresponding Project Management template in Edgeless. New template insertions use the native linked-data schedule. Existing manually drawn templates remain unchanged.

Use an existing page table, database or document spreadsheet, or create a native task database. The view recognizes these headers and supports field mapping if your source uses different names.

| Field        | Purpose                                                    |
| ------------ | ---------------------------------------------------------- |
| ID           | Unique stable task key for dependencies                    |
| Task         | Task title                                                 |
| Start        | Date in YYYY-MM-DD format                                  |
| Duration     | Whole calendar days, zero for a milestone                  |
| Dependencies | Comma-separated predecessor IDs (finish-to-start)          |
| Progress     | Completion from 0 to 100 (a percentage string is accepted) |
| Deadline     | Optional date for delay tracking                           |
| Status       | Grouping in Kanban                                         |

The Gantt calculates scheduled starts and exclusive finish dates, project duration, critical path, slack, weighted completion and delays. A finish-to-start dependency begins on the earlier task's finish date. Cycles, missing predecessors and invalid values are reported, not silently interpreted as actual results. The Calendar view is a grouped schedule agenda; Kanban groups tasks by editable status. Working-day calendars are a future extension.

Change an editable field in a schedule and its source is updated. Spreadsheet-linked literal fields support **Source of truth**: choosing this view makes that field editable only here until another authorized view reclaims it. Formulas are calculated and are not overwritten from the schedule. Native database and table fields can be edited bidirectionally but they do not yet support an exclusive representation lock. The editor does not write copies of the original values into linked destination documents.

If the source is unavailable, verify its permissions and reopen it. A schedule does not extend your permissions on another page.

### Pinned database cells in a sheet-backed schedule

A Gantt, calendar or Kanban placed in the same document as its source
spreadsheet can edit a scalar native database property exposed through an
explicit pinned relation. The displayed schedule column must actually be
mapped to a compatible field: date for start/deadline, number for duration,
and number/progress for progress. The source database itself may live on
another authorized page. Other pinned property types, headers, unsupported
or hidden mappings, and chained external sheet references stay read-only.

The schedule draft captures the stable relation, destination placement,
native row/column and current authority before asynchronous authorization.
A remap, stale value or revoked permission invalidates the write; nothing
is copied into the sheet. A local source-of-truth checkbox transfers
authority explicitly, even if another representation currently owns the
property. Sheet-backed direct literal cells similarly support explicit
transfer independently of whether they are currently writable. A second
selection of the same owner restores shared editing.
