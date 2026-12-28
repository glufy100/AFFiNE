# Dynamic blocks — development QA

28 December 2026. Development branch only, based on Community 3fff809f. No changes published to Community or Classic. The investigation uses disposable data rather than an existing personal workspace.

## Feature checkpoints

- Sheet-backed literal data: original grid, embedded grid, projected ranges, chart Data fields and bound diagram labels share canonical values. Exclusive representation control is optional and transferable; source/destination permissions, formula protections and expected value checks are preserved. UI/MCP application policy is not a new server permission.
- Gantt, calendar agenda and Kanban: linked native task views; existing Edgeless gallery now creates a native schedule for new insertions. Dates, dependencies, critical path/slack, delays and progress are calculated using calendar days. Native database/table field authority is a separate follow-up.
- Presentation: live chart update during native frame presentation, direct slide navigation, keyboard controls, optional fade with reduced-motion support.
- Local MCP: accessible-document revision checkpoint (not a persistent event log), preview-first model TP creation with linked equipment-name labels and independent template clones.

## Independent QA

A test-only reviewer ran 163 Vitest tests: 162 passed; one local bridge Unix socket test was blocked by the sandbox (listen EPERM). The same reviewer reproduced three Gantt defects: non-finite HTMLProgressElement value on invalid progress, blank numeric input for percentage strings, and invalid dependency dates shifting valid tasks to an earlier schedule origin. All three were fixed and regression-covered. The final browser test includes invalid progress and percentage display. Five targeted scheduling algorithm tests pass.

A second test-only reviewer ran the stable development web build at 16:05 CET: Chromium desktop 5/5; WebKit desktop 5/5. Six tactile simulations (Pixel 7 Chromium, iPhone 14 WebKit, iPad 7 WebKit; portrait and landscape) verified editing a sheet cell, chart updates, mode navigation, and reload persistence. Mobile phone portrait was partially obstructed by the desktop sidebar; navigating to a cell by address worked. A missing VirtualKeyboardProvider message was repeated during tactile mode switches. Both observations were fixed and retested: six tactile configurations pass without the Go-to-cell workaround and without the missing provider error; five existing desktop layout tests and one dedicated portrait regression also pass. Firefox tested shape, Gantt and presentation on the prior web build, not the final build (network/telemetry restriction). No physical iOS, Android, Windows or Apple hardware tested here.

## Root integrated regression

Stable web build (local assets) and full TypeScript succeeded. Six Chromium app scenarios passed, including initial welcome in English/French, Gantt calculation/write-through, native Gantt template insertion, live shape exclusive authority (transfer to spreadsheet), and live chart during presentation. The shape authority scenario initially failed because a test locator was scoped to the spreadsheet rather than the header containing the button; rerun with the correct accessible locator passed. No implementation suppression or skipped assertion.

Ten BlockSuite presentation scenarios passed (desktop and compact/touch-size) and one native app web frame presentation scenario passed. Multiple targeted unit test groups overlap with the independent 163-test run: do not add their counts together to claim a total distinct number. Separate tests validate property source permissions, template cloning, and source authority.

## Follow-up QA and corrections

A second independent test run passed 65 unit tests and reproduced four further scheduling issues: title editing could overwrite the task ID when no distinct title field existed, rerendering could discard a focused draft, the 501st task could generate an empty Kanban group, and calculated date overflow could truncate years beyond 9999. All four fixes have targeted regression tests (15 scheduling/rendered-DOM tests passed). The follow-up security review was stopped by a platform safeguard and produced no new accessible results; no claim of exhaustive security validation.

The follow-up multi-platform functional reviewer confirmed the mobile corrections, offline edits and rotation, chart updates and reload, CSV round-trip, keyboard authority transfer, and live presentation. One misleading CSV error message was reproduced; an import was correctly rejected in full when a shape held exclusive authority, but the UI reported a validation rule instead of the lock. The new targeted regression verifies the message and preserved values.

Additional code has been added for a native UI to create or change shape/cell links, two-way note table references, typed native database writes, and MCP inspect/change of authorized literal-cell representations. Targeted tests passed: 14 native database adapter tests, 15 MCP cell-representation/registry tests, 16 spreadsheet/reference/CSV tests. The integrated stable-production web build and full TypeScript passed. Three Chromium E2E scenarios verified shape authority transfer, the newly exposed shape source picker plus Edit linked value action, and a Note table reference updating its sheet and chart while the original sheet becomes read-only. The source picker test initially exposed a re-selection/double-click interaction after closing the modal; a dedicated accessible toolbar action now makes the edit explicit. The first table test targeted a display-contents host; the corrected actual table-cell locator passed. No assertions about physical hardware or native app release are made. Generic native database/table exclusive locks remain intentionally unexposed while their native history and structural edit paths are not fully guarded.

## Remaining

Other dynamic block types, native database/table source-exclusive authority (including direct writes and undo), typed relational data, reusable group definitions, connector property adapters, more MCP operations and large-sheet performance require separate validation. No release packaging, CI job or native platform validation is implied by the web-only build. See the [roadmap](../dynamic-blocks-roadmap.md).

## Third functional QA pass and fixes

Independent Chromium/WebKit tests of the 16:26–16:32 builds confirmed the preceding Gantt fixes, editable native shared database values on desktop, synchronized Note/Endless table references, and corrected CSV refusal. They uncovered three additional functional defects: native independent Gantt creation attempted to use a newly inserted database model before it materialized in the outer transaction, creating orphan duplicate databases; mobile budget initialization/custom linked-view editing incorrectly inherited the experimental native mobile editing flag; the new shape value button was not keyboard focusable.

The 16:41 stable web build and full TypeScript succeeded after repairing these. The native Gantt E2E activates creation twice, asserts exactly one linked database, adds a task with ID and duration, edits duration and verifies persistence after reload. It passed without retries (Chromium). The iPad landscape database regression passed without retries in both Chromium and WebKit: cost initialization, typed edit, dashboard aggregate, checkbox/title and persistence. The shape UI regression passed with keyboard focus and both Enter/Space actions. The native mobile database feature flag remains unchanged; the custom authorized data views work as intended. No native physical device validation or release packaging is claimed.

The global lint hook identified three promise-await warnings in an existing chart test caused by the updated async data API. The test was updated to await the actual callbacks; 14/14 chart-model tests passed.

## Functional regression after Codex quota

The independent functional reviewer reproduced normal-page duplication defects on the 16:41 build: a duplicated independent Gantt could still edit the original database, and a duplicated bound shape could lose its cell binding. Corrections are underway in the isolated development branch. The subsequent Codex functional audit reached its usage limit and returned no new findings.

The root ran seven existing real Chromium UI scenarios on the 16:41 build, all passed without retries: independent plus two linked series and source switching; chart selection/delete/restore; retained chart selection after settings save; spreadsheet keyboard navigation; narrow-screen chart settings and focus restoration; snapshot restoration with chart sources; synchronized chart and spreadsheet across two tabs. These results do not cover the duplication corrections or subsequent connector/database work.

The same seven scenarios ran in headless WebKit: six passed; snapshot import timed out waiting for the file chooser. An independent minimal HTML reproduction showed the same difference without AFFiNE: a hidden dynamically created file input's showPicker() produced no chooser event, while input.click() did. The existing shared browser file-input fallback now uses direct input activation; the native picker path is unchanged. Full TypeScript and stable web build passed, and the integrated WebKit snapshot scenario passed without retries (28.7 s), including restored chart links and editing the restored sheet independently. Physical Safari is not confirmed.

## Second development lot

Integrated TypeScript and stable production web build succeeded. Native database mutation/history/reactive authority foundation: 7 focused tests passed, with exclusive UI intentionally not enabled. Connector label projection/native model: 9 focused tests passed; MCP connector, export, search, audit and registry: 24 targeted cases passed. Chromium and WebKit native connector E2E passed without retries: link a previously unlabeled connector, edit its source through keyboard and double click, transfer exclusivity, update from source, preserve persisted Yjs geometry/data, and unlink to restore the authored fallback. Native canvas deletion guards and component grouping require follow-up.

Copy remapping: 7/7 pure copy/storage tests, and Chromium E2E 2/2 without retries. A copied Gantt task duration changes 3→7 only in the copy; a copied welcome shape remains linked to copy B3 (34→37) and budget cost changes 12→56 without altering the original. WebKit passed both duplication scenarios. The initial programmatic fill/blur did not commit the budget edit; the real keyboard Tab interaction committed 12→56 and independently confirmed shape and budget isolation. No further product code was changed for that test. An additional three Chromium regression scenarios passed on the integrated second build: snapshot restore, note reference write-through and live data during presentation.

## Post-checkpoint baseline for the third lot

Second checkpoint 6e64b889 is local and passes the commit hooks. The next full Chromium linked-data/mobile run (on its production build) passed 6/8: direct synchronized text, native-table alias, cross-page linked database filtering/edit, same-page typing, plus phone and tablet viewport cases. It exposed two linked database regressions in the existing UI suites: same-page independent list title does not reach its source after input; an edited title is lost when immediately changing sort order. The failures are being addressed in the third lot (preserve stable row source and dirty draft until the write completes with fresh permission). These are not marked resolved until verified on the next build.

The two mobile/tablet scenarios also passed without retries in WebKit on the second checkpoint: responsive phone spreadsheet mode and native shared database on the iPad-size viewport. These are browser-device simulations, not native iOS or Android.

Six additional native database Chromium regression scenarios passed on the second checkpoint: Excel tab-separated paste, empty cells, larger paste range, popup layering, rich-text document link paste and mention insertion. The clipboard tests ran against fictional data and the real browser UI.

## Third lot integrated build

Full TypeScript and stable production web build passed. Real Chromium UI: all six historic linked-data tests pass, including the two same-page list/sort bugs; responsive phone spreadsheet passed. The iPad-size database regression found a remaining persistence issue: the changed title was visible in the canonical native database before immediate reload but reverted after reload. Correction/verification underway. Native component instances pass real Chromium and WebKit (two instances, scoped group excludes neighbor, editing a label modifies canonical source and both instances, reload then trashed source clears both previews). Connector label/style E2E both pass Chromium and WebKit (4/4). Native local scalar database authority transfers, survives reload, protects source trash, recovers after removing alias, and releases in Chromium; ordinary unlocked local lifecycle 6/6 passed (trash, restore and single/multiple permanent deletion).

All six historic linked-data E2E scenarios also passed in WebKit on the third build, including both earlier list/sort failures. The iPad intermittent immediate-reload reproduction passed under lighter load and with an explicit engine persistence acknowledgement; this is a local storage-queue timing issue, not a deterministic wrong-row edit. A visible save acknowledgement is being added and must be retested under the real UI.

Phase3b rebuild (full TypeScript and web stable) after adding title save acknowledgement: Chromium repeated the menu/list write, row-sorting edit and iPad-size title persist after actual save confirmation twice each, 6/6 passed. WebKit native authority full scenario passed, including actual number editor locked until transfer and recovery after deleting an alias; WebKit iPad standalone retry passed without changing the build or assertion (14.2 s), title and cost and checkbox persist after actual saved status and reload. Initial combined run timed out loading the document before any edits, retained as a startup observation rather than a product fix.

## Native canvas baseline before the fourth lot

Third checkpoint b9f6bb41 is local, full hooks passed. Nine existing Chromium UI scenarios on its stable web build passed without retries: connector creation/toolbar and text color, embed mode/size, frame z-order, shape text in black and white, and theme-responsive canvas text. The fourth lot extends shape properties and canonical editing via group instances; these tests are a baseline, not verification of those new changes.

Ten additional existing list/paragraph browser scenarios passed on the third checkpoint in Chromium, including list splitting/tab behavior and collapsed heading indentation, movement and insertion. These are a baseline for the new todo authority protections.

## Fourth lot integrated baseline

Full TypeScript and stable web build passed. Focused tests: native shape projection/guards 13/13; group authored style 5/5; native task checked authority 10/10; actual scalar DB resolution and schedule/write tests 18/18 plus final resolver 6/6 (overlapping); MCP 30 distinct targeted tests. Chromium+WebKit actual group styles and native task authority each passed in both engines, including source write-through, reload, explicit task owner recovery and no stored projection. Shape/connector UI passed 3/3 in Chromium and 3/3 in WebKit, without retries or product changes. Root repeated all ten native list/paragraph E2E regressions on the fourth build, 10/10, and three more integrated Gantt + native database authority cases passed. No native hardware or server-side exclusive enforcement is claimed.
