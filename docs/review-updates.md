# Review the new editing and Local MCP updates

Community and Classic share the same editor changes. Classic retains the original payment and subscription implementation; Community retains local-first editing without checkout.

The following review branches are **cumulative**. Compare each branch with the previous one to see only the next logical change. They use the Community baseline solely for reviewing the editor changes; they are not alternative release editions. The pre-existing Spreadsheet and V1–V4 branches remain independent, so their original review comparisons are not affected.

| Step | Scope                                                                       | Focused comparison                                                                                                       |
| ---- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 01   | Local MCP, native spreadsheet/graph fixes, shared data                      | [Local MCP](https://github.com/glufy100/AFFiNE/compare/33dac8979125785df9293bfb426857f562633f60...review/01-local-mcp)   |
| 02   | Revision guards, safe previews and audit baseline                           | [Guarded batches](https://github.com/glufy100/AFFiNE/compare/review/01-local-mcp...review/02-guarded-batches)            |
| 03   | Global search and coherence audits                                          | [Search and audit](https://github.com/glufy100/AFFiNE/compare/review/02-guarded-batches...review/03-search-audit)        |
| 04   | Multi-page changes and recovery                                             | [Multi-page batches](https://github.com/glufy100/AFFiNE/compare/review/03-search-audit...review/04-multi-page-batches)   |
| 05   | Grid, snapping, layout and precise positioning                              | [Grid and placement](https://github.com/glufy100/AFFiNE/compare/review/04-multi-page-batches...review/05-grid-placement) |
| 06   | Rounded connectors and route handles                                        | [Connectors](https://github.com/glufy100/AFFiNE/compare/review/05-grid-placement...review/06-connectors)                 |
| 07   | Line jumps, groups, shape presets, pens, component exchange and live labels | [Diagramming and ink](https://github.com/glufy100/AFFiNE/compare/review/06-connectors...review/07-diagramming-ink-links) |
| 08   | Linked widget selection and canvas rendering                                | [Linked blocks](https://github.com/glufy100/AFFiNE/compare/review/07-diagramming-ink-links...review/08-linked-blocks)    |
| 09   | Welcome guide in Note, Edgeless and Spreadsheet                             | [Three-mode welcome](https://github.com/glufy100/AFFiNE/compare/review/08-linked-blocks...review/09-three-mode-welcome)  |

Step 07 combines several interdependent prototypes. For smaller code reviews within this step, inspect the following paths separately:

- Connectors / crossings: `blocksuite/affine/gfx/connector`, `blocksuite/framework/global/src/gfx/rounded-path.ts`.
- Grouping and shapes: `blocksuite/affine/model/src/consts/shape-presets.ts`, `blocksuite/affine/gfx/shape`, group operations in `packages/frontend/core/src/desktop/local-mcp/canvas.ts`.
- Ink and partial erasing: `blocksuite/affine/gfx/brush`, `blocksuite/framework/global/src/gfx/erase-stroke.ts`.
- Component import/export: `packages/frontend/core/src/desktop/local-mcp/canvas-component.ts`.
- Live labels and shared rendering: `packages/frontend/core/src/components/spreadsheet/live-values.ts`, `packages/frontend/core/src/desktop/local-mcp/canvas-vector.ts`.
- MCP schema changes: `packages/frontend/apps/electron/src/main/local-mcp/tools.ts`; this shared integration file also exposes the drawing and data operations.

Review the [roadmap](../ROADMAP.md) for what has been tested and the remaining limitations. The Mac edition was tested locally. A complete cross-platform release is still a separate build and validation task.

## Edition integration validation

The Community branch uses the verified editor revision. The equivalent commits were applied independently to Classic, rather than merging Community's removed payment implementation. The changed editor code is identical between editions, apart from edition-specific translation resources and documentation. No backend payment files were changed by the Classic integration.

Classic: TypeScript, its own production renderer build and six isolated desktop scenarios passed (explicit spreadsheet/layout application, diagram presets and pens, linked block selection, linked export permissions, first-launch guide and reopening the guide in a second workspace). The local tests reuse the shared macOS Electron/native binary because its source is identical across editions. They do not verify remote payment, account services or platform installers.

The source-only integration does not publish new binaries. Run the existing full build workflow when ready to validate a release.
