# Dynamic blocks: CI follow-up

The first test matrices after the dynamic-blocks update were Community run
[29](https://github.com/glufy100/AFFiNE/actions/runs/52365252823) and Classic run
[30](https://github.com/glufy100/AFFiNE/actions/runs/52365271089), dispatched on
28 December 2026 with `test_only=true`. The following corrections preserve the
application behavior and extend or update the test contracts; no failing test
has been disabled.

- Regenerate the BlockSuite Store API documentation. TypeScript itself passed,
  but the CI check detected an uncommitted generated interface.
- Select the data checkbox by its accessible name in the action-button test;
  separately assert that the new source-of-truth checkbox remains unchecked.
- Align database, calendar and Gantt test fixtures with the new APIs; verify
  that foreign rows cannot receive database writes.
- Check the exact local-only and synchronized MCP tool sets, retaining the
  permission assertions. Use a DOM-capable environment for the workspace test.
- Isolate the connector test viewport and wait for the scheduled DOM update,
  retaining geometry and Yjs checks. Community: seven tests passed in each of
  Chromium, Firefox and WebKit, plus the nearby Chromium suite (56 tests).
- Simulate the current native image-picker cancellation path and confirm cleanup.
- Verify calculated chart cells are read-only before replacing a formula directly
  with a literal and exercising the two-browser synchronization. The complete
  cloud test still requires the CI services.
- Document the temporary/default spreadsheet view distinction and the stable
  semicolon argument separator for formulas; add regression checks.

Independent Chromium tests of freshly compiled Community `f9f813b1a` and
Classic `99ad4aa78` confirmed linked chart writes across Spreadsheet, Page and
Edgeless, reload persistence and selection retention (including simulated touch
layouts). The default view behavior also existed in the preceding Classic
revision. The formula grammar remains compatible: commas between digits are
French decimal separators, not argument separators; semicolons are unambiguous.

GitHub reported unavailable hosted runners for the cancelled Apple Silicon
native, desktop and iOS jobs. The Classic server test failure in the unchanged
public-root controller suite needs an independent rerun; the Community server
suite passed. Local IPC and full synchronized cloud tests are subject to the
available environment. No release should be treated as validated until the new
CI matrix has completed and remaining platform restrictions are documented.

## Desktop follow-up (runs 31 and 32)

[Community 31](https://github.com/glufy100/AFFiNE/actions/runs/52378112342)
and [Classic 32](https://github.com/glufy100/AFFiNE/actions/runs/52378383098)
finished with 61 and 63 successful jobs respectively. Windows and Linux each
reported the same five desktop failures (55 other desktop tests passed).
The remaining Apple failures arose from unavailable hosted runners and the
consequent missing native artifact; the iOS and Apple Silicon desktop runtime
remain unverified.

- Fix an actual MCP rich-text write regression: do not read text from an
  unattached Yjs type. Pass the validated string through the canonical update
  path, and construct native Text when initializing new rows. The new
  regression test reproduced the empty value before the fix and checks
  replacing, clearing and restoring a property afterward.
- Add visible icons for native database linking and source-of-truth controls;
  keep contextual spreadsheet actions compact in the document header.
  Retain merge/unmerge data and accessible labels, including in a narrow view.
- Exercise canvas batch rejection with source-of-truth bindings active, then
  unlink and preview again before applying a portable diagram. Preserve the
  whole-document rollback lock and verify the document revision is unchanged
  after rejection.
- Exercise the desktop canvas toolbar through its real pagination instead
  of assuming every tool is on the first page; retain all drawing assertions.

The next GitHub test-only matrices must verify the actual Electron runtime.
No tests have been disabled and release publishing remains off.
