# AFFiNE Community

Default edition for local editing and self-hosting, with billing and checkout removed. This independent fork of [AFFiNE](https://github.com/toeverything/AFFiNE) by glufy100 includes the spreadsheet, live charts and all four editor updates.

## Choose a full edition

- [Community](https://github.com/glufy100/AFFiNE/tree/affine-community) is the default branch. It omits the payment services and purchase screens.
- [Classic](https://github.com/glufy100/AFFiNE/tree/affine-classic) keeps the upstream services and their access controls.

Both editions include the same editing tools. The original five contribution branches remain independent. [Nine new focused comparisons](docs/review-updates.md) cover the updated MCP, drawing tools and welcome guide.

## Try it in a new workspace

A fresh local workspace opens **Welcome to AFFiNE** (Bienvenue dans AFFiNE), a fictional event project with three interactive views of one document:

- **Note:** native columns, callouts, collapsible sections, a budget database, linked views, dashboard, synchronized text and action buttons.
- **Edgeless:** a complete diagram board with rounded connectors, a linked database, the same live chart, a cell-backed label and four pen styles.
- **Spreadsheet:** a formatted worksheet with formulas, checkboxes and the live chart. Change B3 from 18 to 24 and the total changes from 45 to 51; the chart and canvas label reflect the change.

In an existing workspace, choose **Discover AFFiNE** in the sidebar under Others to open a separate guide on demand. Existing notes and older guides are not overwritten.

![The editable Edgeless welcome project](docs/welcome/edgeless.png)

[See the spreadsheet view](docs/welcome/spreadsheet.png). The screenshots are from a fictional test workspace.

Advanced diagramming and Local MCP tools are included. See the [roadmap and validation notes](ROADMAP.md), [Local MCP guide](docs/local-mcp.md) and [focused review branches](docs/review-updates.md). The new macOS flow is validated locally; other platforms still need independent testing.

| What you want to do | Guide |
| --- | --- |
| Calculate a budget, import CSV or build a chart from cells | [Spreadsheets and charts](docs/spreadsheets-and-charts.md) |
| Organize a page into columns and collapsible sections | [Page layouts](docs/editor-v1.md) |
| Share data between notes without copying it | [Linked databases and synced blocks](docs/editor-v2.md) |
| Follow live totals and filtered views | [Dashboards](docs/editor-v3.md) |
| Turn repeated tasks into reusable actions | [Buttons and templates](docs/editor-v4.md) |
| Connect Codex to a workspace on this computer | [Local MCP](docs/local-mcp.md) |

## What changes in this edition

- The app has no subscription store, billing screens, plan upgrades, Enterprise license purchases or in-app purchases. The server has no Stripe or RevenueCat checkout, webhooks or payment worker.
- Local editing works without a subscription. Sync, collaboration and AI depend on the connected server. Existing permissions, quotas and model access checks still apply. The fork does not supply hosted storage or AI credits.
- Existing database migrations and license validation remain for compatibility. Switching clients does not cancel a subscription with an external provider. Use the original service to manage an existing subscription.

## Build and compatibility

See the [build guide](docs/BUILDING.md). Use a separate test profile and a fresh test database when trying this branch. Older clients that call billing or license-management APIs need their matching server.

[Build & Test](https://github.com/glufy100/AFFiNE/actions/workflows/build-test.yml) runs the full platform matrix on pushes to this branch. Community builds are for testing. Automatic publication of installers and server images remains off for this branch.

## Review one feature at a time

The spreadsheet and V1 start independently from [the same upstream commit](https://github.com/glufy100/AFFiNE/commit/93d43f3c0c99a4f7be8861c3c5421667548abfbb). V2 through V4 build on the previous editor version. None of the four editor branches includes the spreadsheet app. Each comparison below shows one change, its guide and its tests.

| Contribution | Branch | Review only this change |
| --- | --- | --- |
| Spreadsheet and live charts | [affine-spreadsheet](https://github.com/glufy100/AFFiNE/tree/affine-spreadsheet) | [From upstream base](https://github.com/glufy100/AFFiNE/compare/93d43f3c0c99a4f7be8861c3c5421667548abfbb...affine-spreadsheet) |
| V1 · Columns and collapsible sections | [affine-v1-columns-and-toggles](https://github.com/glufy100/AFFiNE/tree/affine-v1-columns-and-toggles) | [From upstream base](https://github.com/glufy100/AFFiNE/compare/93d43f3c0c99a4f7be8861c3c5421667548abfbb...affine-v1-columns-and-toggles) |
| V2 · Linked databases and synced blocks | [affine-v2-linked-databases-and-synced-blocks](https://github.com/glufy100/AFFiNE/tree/affine-v2-linked-databases-and-synced-blocks) | [From V1](https://github.com/glufy100/AFFiNE/compare/affine-v1-columns-and-toggles...affine-v2-linked-databases-and-synced-blocks) |
| V3 · Live dashboards | [affine-v3-dashboards](https://github.com/glufy100/AFFiNE/tree/affine-v3-dashboards) | [From V2](https://github.com/glufy100/AFFiNE/compare/affine-v2-linked-databases-and-synced-blocks...affine-v3-dashboards) |
| V4 · Buttons and page templates | [affine-v4-buttons-and-templates](https://github.com/glufy100/AFFiNE/tree/affine-v4-buttons-and-templates) | [From V3](https://github.com/glufy100/AFFiNE/compare/affine-v3-dashboards...affine-v4-buttons-and-templates) |

For a pull request within the fork, use the previous editor branch as the base for V2, V3 or V4. For an upstream pull request, wait until the prerequisite changes are merged, then rebase the individual change onto the target branch. Otherwise GitHub will include the earlier changes too. Review the diff before submitting.

## Licensing and attribution

This fork retains the [upstream license notices](LICENSE) and [MIT terms](LICENSE-MIT). Review the [separate terms for the backend and shared native code](packages/backend/server/LICENSE) before distributing builds. The name of this fork does not determine the licensing of those components.

## Upstreams

We would also like to give thanks to open-source projects that make AFFiNE possible:

- [Blocksuite](https://github.com/toeverything/BlockSuite) - 💠 BlockSuite is the open-source collaborative editor project behind AFFiNE.
- [y-octo](https://github.com/y-crdt/y-octo) - 🐙 y-octo is a native, high-performance, thread-safe YJS CRDT implementation, serving as the core engine enabling the AFFiNE Client/Server to achieve "local-first" functionality.
- [OctoBase](https://github.com/toeverything/OctoBase) - 🐙 OctoBase is the open-source database behind AFFiNE, local-first, yet collaborative. A light-weight, scalable, data engine written in Rust.

- [yjs](https://github.com/yjs/yjs) - Fundamental support of CRDTs for our implementation on state management and data sync on web.
- [electron](https://github.com/electron/electron) - Build cross-platform desktop apps with JavaScript, HTML, and CSS.
- [React](https://github.com/facebook/react) - The library for web and native user interfaces.
- [napi-rs](https://github.com/napi-rs/napi-rs) - A framework for building compiled Node.js add-ons in Rust via Node-API.
- [Jotai](https://github.com/pmndrs/jotai) - Primitive and flexible state management for React.
- [async-call-rpc](https://github.com/Jack-Works/async-call-rpc) - A lightweight JSON RPC client & server.
- [Vite](https://github.com/vitejs/vite) - Next generation frontend tooling.
- Other upstream [dependencies](https://github.com/toeverything/AFFiNE/network/dependencies).

Thanks a lot to the community for providing such powerful and simple libraries, so that we can focus more on the implementation of the product logic, and we hope that in the future our projects will also provide an easier-to-use knowledge base for everyone.

## Contributors

We would like to express our gratitude to all the individuals who have already contributed to AFFiNE! If you have any AFFiNE-related project, documentation, tool or template, please feel free to contribute it by submitting a pull request to our curated list on GitHub: [awesome-affine](https://github.com/toeverything/awesome-affine).

<a href="https://github.com/toeverything/affine/graphs/contributors">
  <img alt="contributors" src="https://opencollective.com/affine/contributors.svg?width=890&button=false" />
</a>
