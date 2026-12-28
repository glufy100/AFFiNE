# Dynamic canvas labels and components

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

## Typed connector properties

Select a connector and use the field-specific Link or Edit controls for
**Border thickness** and **Color**. Thickness accepts finite decimal values
from 1 to 16; color accepts six-digit hexadecimal values such as
`#007AFF`. Formula results may be displayed, but the canonical formula
cannot be overwritten from a representation. A source with inaccessible or
invalid data displays the authored fallback style. The binding is still
protected and can be removed only after its canonical ownership is released.

The metadata `connector-style:<elementId>:strokeWidth` or
`connector-style:<elementId>:stroke` contains only the reference to the
source page and cell. There are separate writer identities for the label,
width and color. Both native renderers, endpoint markers and line hit-test
use the local effective style. Neither the connector's authored Yjs props
nor its route geometry are rewritten. The normal style picker stays
available: bound fields show an effective read-only value, and unrelated
authored fields remain editable. Removing the link restores the previous
authored style and re-enables its native control.

## Typed shape properties

Shapes use the same typed link editor for **Fill color**, **Border color** and
**Border thickness**. Their independent keys are
`shape-style:<elementId>:fillColor`, `shape-style:<elementId>:strokeColor` and
`shape-style:<elementId>:strokeWidth`. Shape and connector fields have their
own writer identities and each kind allows up to 100 style links per page.

A valid fill color activates the fill in the local projection, including an
originally unfilled shape. Invalid or inaccessible color returns to the
authored fill and filled state; unlink restores every authored property.
The usual color editor marks only the linked fields as read-only. Unbound
fill, stroke, width and stroke style controls remain available; native CRUD
cannot overwrite a linked field or toggle the filled state while the fill
color is linked. For multi-selection, a field is locked if any selected
element links it, avoiding partial static edits. A custom color gesture
interrupted by a newly added binding discards its transient preview instead
of committing a stale authored value. The same source
formula, literal validation, authority and permission rules apply.

The live style appears in canvas and DOM shape rendering and the effective
fill affects hit testing. Width changes do not resize shapes, move connector
attachment points or rewrite any source or destination geometry. Formula
results may update the effective width within its supported 1–16 range but
the original formula is not replaceable through a shape representation.
Dimensions and arbitrary property bindings are intentionally unsupported.

## Linked group titles

Select a native group and use **Link a spreadsheet cell** to bind its title
to an authorized source page and cell, with optional prefix and suffix.
The `group-label:<elementId>` reference and independent
`group:<elementId>` writer support the same authority transfer rules;
group links have their own 100-per-page limit. Other shapes and connectors
remain unchanged.

Only the displayed group title changes. The original Y.Text, group identity,
children, geometry and component definition remain untouched. The renderer
preserves native selection-dependent title visibility and truncates the
effective text to the group's existing width. Edit the canonical value
via the group toolbar or title editor; inaccessible sources show an
unavailable placeholder. Static rename is blocked while linked. The
portable group definition and component picker retain the authored title,
rather than exposing an unauthorized projected source. Explicitly unlink
after releasing authority before deleting or ungrouping the group.

## Linked frame titles

An Endless frame can link its title to a spreadsheet cell through the same
Link/Edit controls as a group. The `frame-label:<blockId>` reference and
`frame:<blockId>` writer allow up to 100 frame title links per page, independently
of the other canvas label limits. This links only the title; frame placement,
child membership, presentation order and geometry are not source-controlled.

The authorized local name appears in the canvas frame title, frame panel,
presentation order menu, and active presentation navigation/announcement.
A change to the canonical source can therefore be reflected while presenting.
Double-clicking the canvas title or frame panel title opens the canonical
source editor. Unavailable data displays a placeholder; unlink restores the
authored title without replacing its original Y.Text. Generic block rename,
deletion, removal from the parent's block tree and frame ungroup are guarded
while bound. Ungroup preflights all selected frames before altering child
membership, and can proceed normally once exclusive ownership is released
and the links removed. The title of a linked frame is not a permanent
snapshot of a private source.

Legacy Note slash-menu and keyboard-menu references to frames and groups, as
well as legacy surface-reference cards, retain authored labels. These menus do
not guarantee the current authorized linked title. In particular, the existing
legacy surface-reference resolver is not a permission-scoped live-value
observer; do not expose a projected private source from that resolver.

## Deletion and history safeguards

Before deleting canvas objects, the native CRUD preflights all selected
objects, nested group descendants (including complete mindmap node
subtrees) and their incident connectors. A single bound label or style
prevents the entire operation. This also applies to keyboard deletion,
toolbar deletion, cut, eraser and the direct native surface mutation. Invalid
or inaccessible binding metadata remains protected. A mindmap branch is
removed together with its descendants, incident connectors and membership
in one native mutation, not by deferred deletion. Transfer exclusive
authority to the original cell or another representation, then explicitly
unlink before deletion.

History and restore are conservatively blocked for a page with any bound
canvas representation: an older undo item could otherwise remove an object
created before its link and leave canonical authority stranded. Unlink
before running history operations that might remove it. These are local
mutation constraints, not a CRDT filter for remote or external edits.

## Synchronized diagram components

The supported native linked component MVP is implemented. A native
`GroupElementModel` defines the canonical diagram; each placed instance stores
only the explicit source reference and an independent local placement. The
bounded projection uses a permission-scoped observer rather than the legacy
surface-reference resolver.

An eligible instance supports editing authored shape labels, typed styles,
source geometry and selected descendants' plain literal bound spreadsheet
values. Changes write through to the authorized canonical object or cell and
other permitted views update without copying the source payload into the
instance. Editing a formula, protected cell, or already-authoritative bound
cell from an instance is refused; the instance does not offer ownership
transfer for that cell. Connector route preview is simplified, nested linked
instances and unsupported members are refused, and portable exports do not
contain private projections. Full connector fidelity, exclusive instance
property authority and the remaining export paths are follow-up work.

See [Native linked component instances](dynamic-group-instances.md) for the
actual supported scope, validation limits, MCP tools, lifecycle and test
evidence. The same release gates apply: local browser verification does not
establish synchronized or mixed-version behavior or native device parity.
