# Connect Codex to AFFiNE Desktop

Local MCP works in the Community and Classic desktop editions. It starts off. It uses the workspace open in the tab where you turn it on. The web and mobile apps do not start a local server.

## Connect on a Mac

1. Open a workspace in AFFiNE. For a first test, use a workspace with sample notes.
2. Open **Settings → Workspace → Integrations → Local MCP**. Check the workspace name, then turn on **Read and search**. Leave **Allow writing** off.
3. Choose **Copy command**. Paste it into Terminal and press Return. This registers `affine-local` in Codex for your user account. Run it once per workspace you connect. If you have an older entry for another workspace, remove it before switching.
4. Keep that AFFiNE tab open. Restart Codex, start a new conversation and ask “Use affine-local to find my meeting notes. Give me the titles only.”
5. To try the spreadsheet reader, ask “Read cells A1:B4 in the Editor workshop spreadsheet. Show the values and formulas.”

The copied command uses the Codex and Node executables bundled with ChatGPT on Mac when available. Otherwise install the Codex CLI and Node.js 22 or later. If you prefer to edit the [Codex configuration](https://developers.openai.com/codex/mcp/), choose **Copy config.toml** and add the section once to `~/.codex/config.toml`. **Copy JSON** is for other clients that use `mcpServers` and stdio.

## Allow changes

Turn on **Allow writing** and restart Codex to refresh its tool list. Ask “Create a page called MCP test with the text First line. Append a second paragraph, then read the page back.” Turn writing off when done. A stale tool list cannot grant write access.

| Tool | What it can do |
| --- | --- |
| `list_documents` | List readable pages, 30 per request |
| `doc_search` | Search titles and text blocks, 10 pages per request |
| `read_document` | Read text from note blocks on the page and canvas, 16,000 characters per request |
| `read_spreadsheet` | Return up to 200 cells, with raw and calculated values limited to 1,000 characters each |
| `create_document` | Create a page with a title and plain text when writing is enabled |
| `append_to_document` | Add a paragraph to the first note on a page when writing is enabled |

For paginated results, use `nextOffset` as the next `offset` until it is null. A search page can have no matches and still have a next page. The tools do not delete, overwrite, edit cells or follow links to other documents. Check the note before retrying an interrupted write.

## Stop or reconnect

- Turn **Read and search** off, close the granting tab, quit AFFiNE or switch workspaces to end the session. Closing the settings panel alone keeps the connection active.
- After restarting AFFiNE, enable the connection again in the same workspace. Writing starts off. Restart Codex if tools are missing.
- To unregister the client, turn the connection off in AFFiNE and run `codex mcp remove affine-local`. If the command is missing from your PATH, use the Codex executable from **Copy command**.
- A single tab can grant access at a time. If startup fails, disable Local MCP in the other tab first. Trashed pages and pages you cannot read are excluded. Your workspace permissions still apply to writes.

The bridge uses standard input and output and a private local socket or named pipe. It opens no network port. Trust only clients and processes you allow to run under your computer account. The selected AI client may send retrieved content to its provider. Changes in a synced workspace follow your normal AFFiNE sync settings.
