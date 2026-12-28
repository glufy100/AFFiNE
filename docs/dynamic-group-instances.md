# Native linked component instances

A component is an explicitly selected native Edgeless group in a source
document. Place a linked component from the Edgeless toolbar, then choose the
source page and a compatible group. Each instance owns only its placement
(bounds, canvas index and lock flag) plus the workspace/page/group identifiers.
It never stores the source diagram or a snapshot of its text.

The instance subscribes to the named document using the same permission-scoped
source observer as other linked blocks. Only that source is open, never all
documents. Trash, permission revocation, missing groups and unsupported
members clear the projection instead of retaining its previous content.
**Open definition** selects the named group in its original Edgeless document.

## Supported MVP

- A bounded group (at most 100 descendants, 12 nested group levels, finite
  geometry and maximum 10,000-unit extent) containing native rectangle,
  ellipse, diamond, triangle shapes and explicitly included connectors whose
  endpoints are both in the group.
- Local vector projection of authored shape geometry, colors, rotation,
  labels and connector endpoints/waypoints. Instance position and size are
  independent from the source. Connector curves and automatic orthogonal
  routing are simplified to an endpoint/waypoint polyline; this is a live
  preview, not a full-fidelity native diagram editor.
- Source permissions are checked before opening, rendering and editing;
  a read-only source can be displayed, but not edited. Destination update
  permission is required for placing/changing an instance and write-through.
- **Edit labels** supports plain, authored Y.Text shape labels. It rechecks
  permissions, the source reference and member identity, lock state, live
  binding metadata and expected text before modifying the actual source
  Y.Text in one native edit group. Other instances and the original update
  from the same source. Linked spreadsheet labels, rich styled/embedded
  text, and locked shapes do not expose this edit action.
- **Edit properties** edits authored fill and fill visibility, border color
  and border thickness from any writable instance. The same shared typed
  parser accepts six-digit hex colors and finite widths between 1 and 16.
  Choosing a fill color enables that fill; hiding or showing it preserves
  its authored color. Color replacement is explicitly a literal (theme-
  conditioned palette values can be replaced, not implicitly flattened).
  The native source shape is updated in one edit group only after both page
  permissions, member identity, lock, raw binding metadata and exact field
  snapshot are checked. Fill color and visibility are compared together to
  prevent losing a concurrent change. A bound or malformed binding disables
  the corresponding field, including visibility when fill color is bound.
  Instances remain independently placed and no destination data is rewritten.
- Bound shape labels, connector labels and styles use authored fallbacks in
  the group preview. This observer does not open their third-party sources or
  project values from an unrelated editor. The preview explicitly notes
  this limitation.
- Unknown, nested linked-instance, missing, cyclic, external-ended or
  oversized content is not rendered. Connectors that are not members are
  never scanned or copied. No private neighboring content enters an instance.

## Lifecycle and scope

The group remains the only canonical object; deleting an instance does not
delete the group. If its source disappears, an instance is unavailable until
an authorized source is available again or the reference is explicitly changed.
Duplication keeps external references external, while same-page references
follow the copied group identity. Portable component exports do not capture
source projections; SVG exports use an explicit placeholder where no
authorized source-render path is available.

Exclusive write-authority selection for group properties, direct geometry
editing through instances, full native connector render parity, nested live
data permissions, and native HTML/PDF/snapshot export fidelity remain follow-up
work. The preview is not an additional editing or source-permission boundary.

Local MCP tools `inspect_canvas_group`, `inspect_canvas_group_instance` and
`place_canvas_group_instance` expose authorized structural inspection and
preview-before-placement with paired source/destination revisions. They do not
return private projected labels or hidden neighbors.

## Checks

Five focused TestWorkspace tests verify native creation, two placements and
canonical label/style write-through with unchanged destination Yjs data,
rejection of unsupported or external members, typed value constraints, coupled
fill visibility, and stale/locked/bound edits refused. Native style E2E expands
the existing two-instance browser scenario.
The expanded real `group-instance.spec.ts` passed without retries on Chromium
(26.8 s) and WebKit (34.9 s): two native toolbar placements in a separate
document, canonical label, fill color, fill visibility, border color and border
thickness edits from one instance and propagation to both and the original,
reload and both views clearing after trashing the fictitious source. Browser
engines are simulated; this is not a physical mobile or desktop app test.
