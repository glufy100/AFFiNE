# Dynamic canvas labels and the next connector/component phases

## Native connector labels

A linked connector label uses the same spreadsheet-cell contract as a linked
shape label. Select a connector in Edgeless and use **Link a spreadsheet
cell**. Select the page and address, optionally enter a prefix or suffix, and
apply the link. **Edit linked value** (or double-clicking the projected label)
opens the source-cell editor. Changes update the original cell and other
authorized representations. **Source of truth** selects the single editable
representation. Remove or transfer exclusive authority before changing the
binding. Formulas, protected cells, locked canvas objects and unavailable
sources are not editable. Source permission is checked again on submission.

The destination stores `connector-label:<elementId>` with the source page,
cell and optional prefix/suffix; the value and editor callback are local
projections. Historical `shape-label:<elementId>` bindings remain unchanged.
The combined limit is 100 linked labels per document; historical shape
bindings have priority. The original authored connector text, its display
flag and its stored label geometry are not overwritten. When the source is
inaccessible, show an unavailable placeholder rather than cached text.
Removing the link restores the authored label, or no label if there was none.

Projected geometry is computed from the connector path and its label offset.
The projected rectangle uses bounded, source-independent dimensions. Value
changes never resize or move the connector, and its hit region and both canvas
renderers use the same projected rectangle. The local projection is not a new
persistent Yjs field or an exported component value. When changing an alias's
canonical identity, inspect the previous source's actual authority and do not
use destination-only spreadsheet undo to remove a later authoritative alias.

## Next phase A: typed connector properties

Do not represent property updates as string substitution into arbitrary
native fields. Keep one small whitelist of source-bound properties, initially
`strokeColor`, `strokeWidth` and optionally `lineStyle`, each with a parser,
constraints, an effective render value and a well-defined unlinked fallback.
For example, color is a validated six-digit hexadecimal color; width is a
finite value within the connector's supported range. Invalid or inaccessible
sources display the authored fallback styling and an explicit unavailable
state. They never cause unbounded dimensions or routing work.

- Extend the metadata with a discriminated target property; preserve existing
  label bindings. Maintain a distinct representation writer identity for each
  property (e.g. `connector:<id>:strokeWidth`); do not change legacy label
  identities.
- Resolve the typed value locally after authorized source acquisition. Use
  getters for effective stroke, width and style in both renderers, endpoint
  markers, connector hit testing, bounds, PNG and SVG. Keep route geometry,
  stored static styles and source values independent of one another.
- The normal connector style toolbar must edit the canonical source, or show
  a read-only control if formula/permission/exclusive authority prevents
  editing. Its usual write path must never bypass a bound property.
- Extend the MCP binder and representation inspect/change operations through
  the same validators and write authorization; preview before structural
  changes. Include the source in read checks and redact its values after
  revocation.
- Verify two connectors and a sheet reading the same field, authority transfer,
  invalid color/negative width, missing source, unlock/unlink, no destination
  revision on source-only change, and identical effective SVG/PNG styling.

## Next phase B: synchronized diagram components

A native `GroupElementModel` in the source document is the definition. A
placed instance references the source document ID and original group ID, with
its own geometry and optional explicit named instance properties. It is not a
persistent copy of the original group's content.

1. Create an instance block/view in Edgeless that renders a **bounded local
   projection** of that group's descendants. Subscribe to the named source
   through `observeSource` and release/revoke the preview immediately when
   source read permission or visibility changes. Avoid using the existing
   `surface-ref` cross-document scan: it searches all loaded documents and
   its Edgeless presentation is a placeholder, neither of which is the
   permission-scoped source contract. Reuse native preview rendering where
   possible, filtered to only the selected group's descendants, internal
   connectors, and required bounds.
2. Provide **Link group / Place instance / Open definition** in the native UI
   and corresponding explicit MCP preview and instantiate tools. Store
   reference + local transform only, not rendered label values, copied source
   model snapshots, attachments, or unauthorized neighboring objects. Verify
   source read and destination update permissions before mutation; reject
   missing groups, unsupported descendants, cycles, and oversized instances.
3. In a subsequent checkpoint allow direct editing of canonical fields from
   every instance. Each edit resolves a stable original descendant ID, validates
   both documents and expected source revision, and uses authorized source
   writes. For linked cells, reuse the existing canonical authority mechanism
   with an instance-specific writer identity. Instance position/size remains
   local, and explicit per-instance overrides are separate from canonical edits.
4. Integrate dependency/audit checks, scoped export, duplication and deletion.
   A portable/static component interchange remains an independent copy of
   explicit authored information and **must not include projected private
   labels or hidden sources**. A synchronized instance remains a reference
   when copied, never a captured private projection. Directly opening the
   canonical definition is always available if authorized.
5. Tests: two instances across documents, source geometry/style/data changing
   in both, editing from a permitted instance, exclusive authority, instances
   with independent transforms, source access revoked in a shared destination,
   no source payload or hidden neighbors in serialized instance/export,
   cycle/revision conflicts, reload and collaboration, mobile layout.

Phases A and B are follow-up implementation work. The native connector-label
checkpoint is the common data-binding foundation, not a claim that typed
stroke properties or synchronized group instances are already implemented.
