# Exclusive task completion (local workspaces)

The checked property of an existing native todo list item can now have a
single designated editor. With no source-of-truth selection, the original
checkbox and all authorized linked blocks write through to the same existing
property. Turning on Source of truth in a native todo or linked block assigns
that placement using a stable source block ID and, for linked blocks, the
destination document/block identity. Switching between Note and Endless does
not change a placement's identity. Selecting a different placement explicitly
transfers ownership; releasing returns to shared editing. The title and text
of the task remain ordinary native text and are not locked by this setting.

The source stores the authority metadata, not a copy of the checked value in
its projections. Alias operations revalidate source and destination access,
model identity, expected authority and value; a typed synchronous write
provides the selected writer identity only to the one checked-property
mutation. The native editor observes auxiliary metadata changes and disables
its checkbox if a linked placement owns it. The native task always offers an
explicit release action to recover after an alias is removed, and permission
revocation never automatically transfers the lock to another placement.

The local Store policy rejects unauthorized checked changes, type conversion,
protected block/ancestor deletion and reparenting, and history/restore while
locks exist. Source page trash/permanent deletion are rejected until locks are
released. Structural selection deletion, merge, split, conversion and paste
have early checks for protected blocks; release before structural rearrange or
paste that could recreate the protected task. The ordinary text field of a
protected todo remains editable. MCP native checked mutations use the same
Store guard, with preflight before a combined text/check mutation. Clones do
not inherit authority records. Recovery controls are only exposed in local
workspace mode, not shared/server workspaces. The MCP exposes matching
inspect/change/list/recover tools with paired page revisions for checked and
authority changes and masked owner identities. It does not bypass native
model identity checks or remove malformed raw records without a source list.

This is a **local editor mutation policy**, not a server-side permission or a
filter on incoming CRDT updates. Plain/rich-text and simple-table cell
exclusive locks remain intentionally unavailable: direct native Y.Text and
reactive-table mutation paths require separate coverage. Arbitrary direct
Yjs writes outside supported UI/MCP/Store APIs are not protected.
