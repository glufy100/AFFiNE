# Permission hardening and editor conventions (2026-12-28)

Applies to both Community and Classic. No entitlement changes, migrations, or public sharing actions are required.

## Permission checks

MCP reads and mutations recheck the current document visibility and observed permissions immediately before access or mutation, including after asynchronous permission checks. Multi-document reads revalidate all sources before returning results. Linked views, chart sources, page mentions, and row links recheck source access before editing the destination.

Action buttons recheck update and, when needed, create-document permission after confirmation and before executing. The same guard is used by immediate and scheduled MCP actions. Attachments recheck document read/update and blob-upload permission before and after storing the blob; a revoked permission prevents inserting the attachment block. Storage already performed by an in-flight upload may still leave an unlinked blob. Sharing and comment operations revalidate their specific rights after confirmation. No permission is granted by these changes.

Regression tests exercise revocation while requests are in flight, successful attachment insertion, and the existing permission-aware action-button path. The permission cache remains the application's existing guard service; this does not change remote synchronization or claim to replace server-side authorization.

## Editor guidelines

New diagram presets, pens, eraser and route options use the existing editor settings dependency-injection interface with English fallback in standalone BlockSuite. The AFFiNE application supplies 28 French/English translation keys via its standard i18n catalog. Stable model and MCP IDs remain unchanged. The new route buttons reuse the editor icon-button component, expose accessible names and toggle states, and handle Enter/Space without invoking the canvas shortcut for editing connector labels.

The deterministic shape and connector style mapping has been extracted from the MCP canvas dispatcher into a dedicated module with unit tests. A before/after harness compared 131 configurations, including fallbacks and rejected routes, with identical behavior. This is a focused refactoring rather than a rewrite of BlockSuite.

## Scope of verification

The selected MCP, linked-data and editor-setting unit tests passed (73 tests on each edition), as did TypeScript and targeted lint checks. The Community production web build succeeded. Chromium passed both English and French diagram-controls scenarios (including Enter and Space) and the interactive welcome guide. WebKit passed the interactive welcome guide, but its simulated connector drag did not create/select a connector, so the route-options scenario could not be completed there. This is not a verified physical-device result or a confirmed regression from these changes. Full platform and remote synchronized-workspace validation remain separate. Existing CI runs target their own exact commit SHA. No installer is released by this source update.
