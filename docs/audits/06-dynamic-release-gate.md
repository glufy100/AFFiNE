# Dynamic blocks — release gate

This is a development-branch release checklist, not a release announcement. The
work in this branch is isolated from the two distribution branches. It should
not be combined with Community or Classic until the intended feature scope and
remaining platform verification are agreed. The eighth development checkpoint
(9d377b18) is 295 files and 32,861 insertions / 1,180 deletions ahead of its
3fff809f Community baseline; treat it as a substantial feature integration,
not a small patch. The existing local distribution references remain
Community 3fff809f and Classic e3b31bdf.

## Confirmed locally

- The stable-production web build and full TypeScript project build pass at the
  eighth checkpoint; each local implementation checkpoint also passed the
  repository's commit hooks, staged formatting/lint and global lint.
- Real Chromium and WebKit browser scenarios cover pinned native database
  selection, stable row identities, typed writes in Tableur, Note chart and Endless, as well as Gantt/Calendar/Kanban,
  transfer and recovery of local scalar authority, chart/KPI recalculation,
  component instances (source labels, styles, geometry, linked values and shared literal edits,
  authorized projection revocation and actual document duplication), frame titles, notes, tables,
  plain-paragraph and native task checked authority and local lifecycle.
- Responsive phone/tablet browser emulations, first-run English/French demo,
  native table and list regression scenarios, snapshot import/restore and
  canvas performance probes have been tested. These tests use fictional
  workspaces, not the user's data.
- Exact results, failures, corrections and test limits are listed in
  [05-dynamic-blocks-qa.md](05-dynamic-blocks-qa.md). Test-suite counts overlap;
  they are not added into a claim of unique full-regression tests.

## Remaining gates

1. Review the complete dynamic-branch diff against the original distribution
   branch, including new block schema, serializers and migration behavior.
2. Test older-client/read-only behavior with the component-instance schema and
   other newly introduced metadata before encouraging mixed-version use.
   Local authority metadata is an application invariant, not a replacement
   for server permissions or a guarantee against old/remote/raw CRDT clients.
3. Verify real synchronized workspace behavior, offline reconnect and conflict
   handling. Use a disposable server/workspace; no personal document migration
   until those tests succeed.
4. Run the full build/test matrix on both intended distribution branches in
   GitHub Actions after authorized promotion. Do not mark runner cancellations
   as successful native builds. Distinguish upstream/environment failures from
   fork-caused errors. Test actual install/launch and retain a rollback build.
5. Verify native macOS, Windows, Linux, iOS and Android targets and real
   touch-device behavior when hardware/builds are available. Browser emulation
   is valuable but not a substitute.
6. Confirm that both branch targets contain the intended changes only, without
   pushing experimental or legacy distribution branches. A production release
   requires an explicit verified commit, build artifacts and release notes.

## Deliberate current limitations

The authorized local editing paths for supported scalar values and placements
are dynamic; this does not imply every arbitrary field, text operation or
third-party block is already editable from every representation. The current
scope and restrictions are in
[dynamic-blocks-roadmap.md](../dynamic-blocks-roadmap.md). In particular, mixed
remote clients, arbitrary linked-reference chains, all rich-text/table
exclusive placements, and unsupported nested group instances must not be
presented as complete until their own implementation and regression gates pass.

## Isolated Classic integration (28 December 2026)

The dynamic delta was applied on a new **local** Classic candidate based on e3b31bdf; the only three-way conflict was generated i18n completeness data, regenerated from the merged resources. Full TypeScript and stable-production web build passed without changing the distribution branch. Community local checkpoint 9d377b18 passed the full hooks.

Classic Chromium regression: ten targeted actual scenarios verified (welcome EN/FR, sheet Gantt authority, native template, independent Gantt, linked frame title, mixed style, phone/tablet, pinned picker). During concurrent execution the native template timed out before editor/New Page startup; unchanged isolated retest passed. The frame scenario assumed presentation started on the previously selected frame; explicitly choosing the actual linked frame via the existing Jump to Slide control makes its live announcement test deterministic. The clarified test passed Chromium and WebKit in both Community and Classic, with no production change.

Classic actual WebKit: plain paragraph delegated authority, pinned Gantt/Calendar/Kanban, pinned chart/grid and two group instance scenarios passed; timeouts under parallel resource contention were rerun serially with identical production code and, apart from the explicit slide selection assertion, unchanged scenarios. Native hardware and server synchronization remain unverified. Neither actual distribution ref was updated or pushed.
