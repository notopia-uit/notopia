# Assistant workspace tree — design

**Status:** Implementation steps 1–5 authorized and implemented, including
assistant registration/history/tool-card labeling. Applicable local checks passed;
live gRPC/database verification remains outstanding in the implementation record.
**Implementation:** [Tree implementation plan](../plans/2026-12-22-assistant-workspace-tree.md).
**Next feature:** [Move-note design](./2026-12-22-assistant-move-note-design.md).

## Intent and agreed decisions

Give the assistant folder/note identities so it can reason about locations before
proposing a move. Reuse the existing `GetWorkspaceTree` application query through
a new internal gRPC method. The user accepted its potentially large database
fetch; a new paginated query is explicitly not part of this work.

The AI service must not call the note service's public REST endpoint internally.
The REST contract and valid-request behavior remain unchanged. The shared root
ownership guard also rejects foreign-root requests on that existing path.

## Tool contract

`getWorkspaceTree({ rootFolderId?, depth? })`

- `rootFolderId`: optional UUID; omission selects the active workspace root.
- `depth`: integer 1–3, default 2, using the existing query's descendant-depth
  semantics. The selected root is included separately.
- User and workspace come from the trusted task context, never model arguments.
- Trashed items are excluded. Current workspace read access is checked at
  execution; the note application query also checks the forwarded user's access.
- Preserve the current assistant server-tool approval policy. The editor's
  separate tool set does not gain this tool.

The response identifies the workspace, selected root and requested depth and
contains folders with IDs/names and their notes/children. Note entries contain
IDs/names, not content. Preserve available folder icons where useful.
Return `truncated` when the 500-node model-facing cap omits nodes, counting the
root, folders and notes. Retain ancestors when trimming; traversal order must
be deterministic. A depth-limited result is not a complete workspace snapshot
even when `truncated` is false.

## Ownership and data path

```text
Assistant tool (trusted user/workspace)
  → AI NoteService adapter
  → NoteService.GetWorkspaceTree RPC
  → existing app.GetWorkspaceTree query
  → existing tree read model
  → protobuf tree
  → bounded model-facing result
```

The RPC request has user ID, workspace ID, optional root folder ID and depth.
It does not allow trash inclusion or arbitrary sort expressions in this initial
contract. Validate IDs and depth before invoking the query.

A supplied root must belong to that workspace and be non-trashed. Workspace
permission alone does not prove folder ownership. Validate this using existing
folder data before retrieving/returning a foreign subtree; return a safe error
for missing, trashed or foreign roots, never their contents.

## Failure and consistency

Reuse existing adapter timeout and safe tool errors. An unavailable or oversized
tree produces failure, not a fabricated empty tree. A successful result is a
point-in-time observation, not authority for a later mutation.

The 500-node cap is applied after retrieval: it does not bound database work,
the internal gRPC response, or peak memory. Shallow trees can still be wide.
Timeout/message-size failures remain an accepted trade-off; pagination is
separate future work.

## Acceptance criteria

- Authorized root/subtree retrieval uses the existing query.
- Foreign or trashed roots never disclose data.
- The result accurately distinguishes depth selection and node truncation.
- Native approval, saved render-only history and editor behavior are preserved.
- No move action, public endpoint, dependency or new paginated query is added.
