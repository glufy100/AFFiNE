# Cloud integration and regression repair (2026-12-28)

Upstream canary: `84b8899bc5c84bc7cf4a5c4596f6dc5c074a8a8f`. Both editions integrate the 27 missing commits, including the two new dependency security updates. Community retains its existing entitlement boundaries and does not restore checkout, payment workers, automatic seat billing, or paid seat mutation endpoints. Classic retains upstream billing.

## Repaired from Build & Test #21

- Sorted imports, type-only imports and explicit handling of absent linked-view data. Used the repository's Oxlint, Oxfmt, nightly rustfmt and Rust Clippy.
- Regenerated the workspace package graph for the server's reader dependency. Verified the pinned i18n and GraphQL generators on both editions.
- Registered the linked-data and action-button block schemas in the global transformer schema. Markdown and HTML export of the new welcome guide no longer fail with “Flavour schema not found”.
- Kept the first-run guide, both older starter pages and the chart example. Updated stale test selectors for the welcome title, French spreadsheet paste/menu controls, and the sample budget row. The UI tests continue exercising actual actions rather than skipping coverage.
- Checked source-document visibility for projected cell and canvas data at the end of searches, including cross-page authorization changes during a scan. Added a regression test for source revocation and one for the shared transformer schema.
- The Community BYOK test now checks the existing edition-specific denial message; permission rules are unchanged. Classic retains its own test.

## Verification and limits

Both editions: dependency install with the pinned lockfile, TypeScript, Oxfmt, Oxlint and rustfmt. Server Rust compilation and Clippy were run in the Linux cloud environment. Community targeted editor/MCP unit tests: 111 passed, plus the workspace schema registration test. A production web build succeeded. Seven of the eight selected web UI scenarios passed on a local Chromium browser: French tableur, welcome guide, workspace starter documents, both export formats, linked-page paste, and the embed modal.

The collection-to-favorites drag test still fails. Its production components were not changed by this patch; no test was disabled. The Windows disk-sync retry and the macOS spreadsheet-history regression still need platform CI; the latter's test now selects cells away from the floating chart. Full native/runtime server tests and platform signing, packaging, and remote workspace synchronization are not established by these checks.

Do not remove the payment distinction or re-enable release publication just to obtain a passing test result. Use the existing CI workflow for cross-platform validation. No installer is built or released by this source-only update.
