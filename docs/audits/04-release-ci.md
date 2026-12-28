# Release validation follow-up

2026-12-28. Build & Test #25 (Community) and #26 (Classic), validation only.

- The BlockSuite playground requested Shoelace 2.11.2 icons from jsDelivr even though 2.20.1 is installed. CORS failures cascaded into hundreds of test failures. Use local, installed SVGs and the checked-in application font fixtures; the regression test blocks the known CDNs and verifies rendered icons and loaded Inter.
- A collection drag used stale coordinates after creation: the captured native dragstart targeted First Folder instead of the collection. Wait for the source to settle, then use the existing pointer drag helper with a live target. The original assertions remain intact.
- A note-child drag could pass a non-graphics block to graphics bounds calculation. Reject non-graphics models at the drag handle anchor.
- Frame order compared raw values because its signal detection inspected the model rather than its props. The presentation toolbar could show an old title or viewport after reordering. Read the actual signals and update the viewport when the current frame changes identity. The existing ordering test now asserts the viewport centre too.

Local verification on Chromium: 18 previously affected BlockSuite tests and offline-assets regression passed without retries; the two collection/favorites scenarios passed. The two playground production builds were byte-identical across 893 output files (excluding TypeScript build metadata). Targeted TypeScript, repository TypeScript, lint and formatting were checked. Full GitHub CI and native platform packaging remain separate gates; no release was triggered.
