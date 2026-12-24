# AFFiNE Community

An independent, free fork of [AFFiNE](https://github.com/toeverything/AFFiNE) by glufy100. The **affine-community** branch combines the spreadsheet and chart tools with all four editor updates. It is maintained separately from the upstream project.

## Try it in a new workspace

Open **Getting Started → Editor workshop**. Change a value in the budget spreadsheet, return to the note and watch the linked chart update. Try the action button to add a task. On the edgeless canvas, select a chart to move or resize it.

| What you want to do | Guide |
| --- | --- |
| Calculate a budget, import CSV or build a chart from cells | [Spreadsheets and charts](docs/spreadsheets-and-charts.md) |
| Organize a page into columns and collapsible sections | [Page layouts](docs/editor-v1.md) |
| Share data between notes without copying it | [Linked databases and synced blocks](docs/editor-v2.md) |
| Follow live totals and filtered views | [Dashboards](docs/editor-v3.md) |
| Turn repeated tasks into reusable actions | [Buttons and templates](docs/editor-v4.md) |

## What changes in this edition

- The app has no subscription store, billing screens, plan upgrades, Enterprise license purchases or in-app purchases. The server has no Stripe or RevenueCat checkout, webhooks or payment worker.
- Local editing works without a subscription. Sync, collaboration and AI depend on the connected server. Existing permissions, quotas and model access checks still apply. The fork does not supply hosted storage or AI credits.
- Existing database migrations and license validation remain for compatibility. Switching clients does not cancel a subscription with an external provider. Use the original service to manage an existing subscription.

## Build and compatibility

See the [build guide](docs/BUILDING.md). Use a separate test profile and a fresh test database when trying this branch. Older clients that call billing or license-management APIs need their matching server.

[Build & Test](https://github.com/glufy100/AFFiNE/actions/workflows/build-test.yml) runs the full platform matrix on pushes to this branch. Community builds are for testing. Automatic publication of installers and server images remains off for this branch. Older V4 releases are separate editions.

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
