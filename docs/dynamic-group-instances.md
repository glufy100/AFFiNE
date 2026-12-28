# Native linked component instances

A component is an explicitly selected native Edgeless group in a source
document. Place a linked component from the Edgeless toolbar, then choose the
source page and a compatible group. The picker checks one page of up to 40
groups at a time with previous/next controls. Each instance owns only its placement
(bounds, canvas index and lock flag) plus the workspace/page/group identifiers.
It never stores the source diagram or a snapshot of its text.

The instance subscribes to the named document using the same permission-scoped
source observer as other linked blocks. Only that definition and, if present,
its selected descendants' explicitly named sheet sources are opened, never all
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
- **Edit source geometry** moves and resizes eligible native shapes from an
  instance. It captures the complete authored bounds and source text/font
  state, rechecks both pages' permissions, group/member identity, ancestor
  path, lock and incident connector state, and preflights prospective group
  extent and endpoint geometry. Source coordinates must be finite within
  ±1,000,000 and dimensions within 10–10,000. The native shape size
  normalizer may enlarge a requested dimension to fit authored text; the
  native surface store's connector watcher recalculates attached internal
  edges. External/unlisted/locked edges, grouped ancestors outside the
  selected root, bound or rich labels, malformed geometry and oversized
  results are refused rather than altered indirectly. Two placed component
  transforms remain independent and unchanged.
- Selected descendants' explicitly bound shape/connector labels and styles
  are rendered using separate, per-instance authorized sheet leases. No
  unrelated group descendants, pages, projected editor caches, or transitive
  references are read. At most 100 references and 32 named sheet documents
  are evaluated; malformed metadata, linked targets, hidden merged cells and
  failed calculations are unavailable. Local formulas are permitted only on
  bounded sheets without links or merges. A missing or revoked source
  immediately returns to authored fallback on the next render. Eligible plain
  literals can be edited from an instance through **Edit linked values**;
  definition, placement and source sheet permissions are refreshed together.
  Exact binding and cell identity, raw value, member hierarchy and locks are
  checked again before the authorized canonical sheet write. Formulas, covered
  links and merges, malformed range metadata, checkbox cells and any existing
  authority marker remain read-only. No exclusive owner transfer from this
  editor, no projected values serialized or written to another model.
- Unknown, nested linked-instance, missing, cyclic, external-ended or
  oversized content is not rendered. Connectors that are not members are
  never scanned or copied. No private neighboring content enters an instance.

## Lifecycle and scope

The group remains the only canonical object; deleting an instance does not
delete the group. If its source disappears, an instance is unavailable until
an authorized source is available again or the reference is explicitly changed.
The component schema is registered in both live stores and the shared
snapshot transformer. Duplication keeps external references external, while
same-page references follow the copied group identity. If a reference is
invalid or unsupported, a read-only instance explicitly shows source
unavailable. Portable component exports do not capture
source projections; SVG exports use an explicit placeholder where no
authorized source-render path is available.

Exclusive write-authority selection for group properties (including geometry),
full native connector render parity, nested instance references, exclusive cell authority from
instances, and native
HTML/PDF/snapshot export fidelity remain follow-up
work. The preview is not an additional editing or source-permission boundary.

Local MCP tools `inspect_canvas_group`, `inspect_canvas_group_instance` and
`place_canvas_group_instance` expose authorized structural inspection and
preview-before-placement with paired source/destination revisions. They do not
return private projected labels or hidden neighbors. MCP also lists actual
instance members and previews authored label/style/geometry editing with
paired revisions. Shared literal bound-cell inspection and editing open
only the requested canonical sheet and require all three page revisions;
existing exclusive authority or protected/formula cells are refused.

## Checks

Fourteen focused group tests verify native creation, canonical label/style/
geometry edits, connector rerouting, bounded shape and sheet projections,
third-source lease revocation, protected-cell/literal editing and stale
reference rejection, plus real native snapshot round-trip and same-page
group remapping without copying projected values. The shared global schema
test verifies component registration. Before the schema fix, the real
snapshot test reproduced a missing component-instance flavour schema;
after registration all 15 targeted tests pass.

The expanded real phase 7 group scenario ran on Chromium (39.7 s) and WebKit
(56.6 s after allowing additional cross-tab startup time; initial WebKit
attempt timed out during original document load). It verifies two native
toolbar placements, canonical label/style/geometry and connector endpoint
edits, reload, the named sheet's literal/formula/color/width updates, direct
shared literal write-through, formula and authority protection, discard of
an unsaved draft on source trash, authored fallback and clearing of both
previews when the original group document is trashed. No destination Yjs
write, copied source values or changed placement transforms.

Browser engines are simulated, not physical mobile or desktop app tests.
