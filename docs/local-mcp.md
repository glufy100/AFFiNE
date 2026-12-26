# Use AFFiNE Desktop with Codex

Local MCP connects an AI client to an open workspace in the Community and Classic desktop editions. It starts off. You choose which workspace the client can see and whether it can make changes. Web and mobile clients do not host the local connection.

## Connect on a Mac

1. Open a workspace in AFFiNE. For a first test, choose one with sample notes.
2. Open **Settings → Workspace → Integrations → Local MCP**. Check the workspace name. Turn on **Read and search** and leave the other switches off.
3. Choose **Copy command**. Paste the command into Terminal and press Return. This registers `affine-local` in Codex once for this workspace. Skip this step if you already registered the same workspace and app location.
4. Keep that tab open. Restart Codex after installing or upgrading the bridge. Start a conversation and ask “Use affine-local to find my meeting notes. Return only the titles.”
5. To connect another workspace, open it in a separate AFFiNE tab, enable **Read and search** there and use **Copy for another workspace**. Run that workspace’s command once. Give the client the connection name to use in your request.

You can connect up to eight different workspaces. Each tab has independent access settings. Only one tab can host a given workspace.

The command uses the Codex and Node executables bundled with ChatGPT on Mac when available. Otherwise install the Codex CLI and Node.js 22 or later. To configure Codex manually, choose **Copy config.toml** and add the section once to `~/.codex/config.toml`. For clients that use `mcpServers` and stdio, choose **Copy JSON**.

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

- **Sheets.** Read up to 200 cells per call. Import CSV at a chosen cell, or export up to 2,000 cells as semicolon-separated calculated values. Review untrusted input before importing formulas.
- **Excel.** Import the first or a named XLSX sheet, up to 10,000 explicit cells. Export a range of up to 5,000 cells. Transfers use values, including cached formula results when available. Formatting, macros and live Excel formulas do not round-trip.
- **Documents.** Import Markdown headings, lists, tasks, quotes and fenced code, or append DOCX paragraph text. Importing a PDF attaches the file. Markdown, DOCX and PDF exports focus on note text. They do not reproduce the original layout or a full drawing.
- **Files.** Attachments and binary document transfers have a 2 MiB input limit. Split large inputs first. For paginated reads, follow `nextOffset` until it is null, even when a search page has no matches.

## Check changes and disconnect

Ask “List recent MCP changes. Which can still be undone?” The history shows up to 50 actions from this session. Up to eight eligible content changes can be held for undo. A subsequent change to the same page, including a synced edit, invalidates the previous undo. Ask to undo a specific change by ID while all three change permissions are enabled. For a trashed document use restore instead.

Turning off a change permission expires pending undo operations and cancels schedules. Disconnecting also clears the history. To disconnect, turn off **Read and search**, close the granting tab, switch its workspace or quit AFFiNE. Closing the settings panel alone keeps the connection active. Enable access again after reopening AFFiNE. Changes start disabled.

To remove the default registration, run `codex mcp remove affine-local`. For additional connections use the name from the copied command. If Codex is missing from your PATH, use the executable shown in **Copy command**.

The bridge uses standard input and output and a private local socket or named pipe. It opens no network port. Trust only clients and processes you allow to run under your computer account. Your AI client may send retrieved content to its provider.

## Desktop and server connections

The desktop bridge exposes up to 84 tools in a local workspace or 89 in a synced workspace, depending on permissions. It works without installing a server update.

The separate server MCP endpoint has its own authentication, access rules and deployment. The extended server offers 13 read tools covering document lists, search, note text, blocks, canvas, charts, chart sources, attachment metadata, database rows, sheet ranges, sheet search, CSV and Markdown. It reads stored workspace data. It does not provide the desktop editing and automation suite. Installing the Mac app does not upgrade a remote server.
