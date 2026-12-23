# Assistant move note — design

**Status:** Implemented and enabled in writable assistant requests without an
editing target. Lifecycle and connected frontend/backend checks pass locally.
Live gateway, note-service mutation authorization and Redis/PostgreSQL integration
remain unverified in this delivery; local fixtures do not perform real workspace moves.
**Implementation:** [Move-note implementation plan](../plans/2026-12-22-assistant-move-note.md).
**Prerequisite:** [Tree discovery design](./2026-12-22-assistant-workspace-tree-design.md).

## Intent and scope

Move one existing note to one existing folder within the active workspace after
explicit user confirmation in the sidebar. The model proposes; the user decides;
the existing note API authorizes and performs the mutation.

Reuse the existing Chat, AssistantRunner, continuation ticket and move endpoint.
No new runner, workflow, public move endpoint or BlockNote integration is needed.
Folder moves, batches, cross-workspace moves and automatic rollback are excluded.

## Contracts

Client tool: `moveNote({ noteId, destinationFolderId })`, both UUIDs, no extra
fields. Workspace/user come from the active authenticated context. Labels and
paths are resolved from current workspace data, not model-provided text.

Client outputs:

- `{ status: 'moved' }`: only after the move API returns success.
- `{ status: 'declined' }`: user declined before any mutation request.

Failures are not encoded as success or decline. Show the error and terminate
the task through the existing failure/cancellation path; refresh current state
when possible. This initial version has no automatic retry.

Mutation:

```text
POST /note/workspaces/{activeWorkspaceId}/move-items
{ noteIds: [noteId], folderIds: [], destinationFolderId }
→ 204 on success
```

Continuation: existing `POST /ai/assistant/continue`, carrying the one-use ticket,
existing task/session/run identity and exactly the pending move result. No
document state, editor definitions or replacement message history is needed.
This client tool does not receive a second native server-tool approval gate.

## State transitions and responsibilities

```text
Model proposes move
 → backend stores pending call and emits existing continuation ticket
 → runner opens sidebar preview (no mutation)
 → user declines → tool result declined → assistant continuation
 OR confirms → one move API request
                → success → refresh tree → result moved → continuation
                → failure/uncertainty → error, refresh if possible, no retry
```

Backend validates proposed IDs against the active workspace before exposing the
pending action, using note-service reads, not model assertions. The actual move
API independently enforces current authorization and validity at mutation time.
If existing reads cannot establish destination ownership/visibility, resolve
that gap explicitly before implementation rather than assuming a tree ID is
authorization.

The initial supported move batch contains exactly one browser call and no
approval or editor calls. Reject mixed/parallel batches before publishing an
actionable ticket. Preserve existing editor-only and approval-only flows.
Activation decision approved by the user: without an editing target, offer a
choice of `moveNote` or `openNoteForEditing`, but no document operations. Withhold
both complete inputs until scope and the entire pending batch are validated and
persisted. Reject mixed move/open/approval batches without exposing either action.
Once a task has an editing target, moves are unavailable and the existing
streamed editor path is unchanged. Metadata approval may precede a browser
operation in a later segment; it is not part of the same pending batch.
Withhold move inputs until scope and the entire pending batch are validated;
an end-of-stream rejection alone cannot undo editor operations already streamed.

The runner owns the private ticket and pending promise. Shared workspace-scoped
preview state contains proposal IDs, resolved display information and UI status,
not credentials. The sidebar displays source and destination, including enough
path/identity detail to distinguish duplicate names, with Confirm/Decline.
Do not alter the actual tree before confirmation. Disable confirmation while
submitting. Missing/stale/trashed targets must not silently resolve to another
folder; same-folder moves should be shown as unnecessary, not submitted.

The runner's move branch must work without an editor or BlockNote bridge,
including when an editor happens to be open. It reports the output on the same
Chat and resumes the original task, credit, deadline and step budget.

## Stop, navigation and uncertainty

Stop, deadline, workspace change and unmount close an unsubmitted proposal and
invalidate callbacks. Historical tool messages are display-only and cannot
reopen an actionable preview.

Once submitted, aborting a request cannot guarantee the server did not move the
note. A lost response is an uncertain outcome: do not retry automatically, claim
rollback, or label it declined. Refresh and ask the user to verify. If the move
succeeds but continuation fails, the move remains applied.

There is no atomic transaction between the move API and Redis continuation and
no new idempotency key in this design. One-shot UI submission and task claiming
are not an exactly-once mutation guarantee. A client result is a report, not
server-verifiable proof of mutation.

## Acceptance criteria

- Preview and confirmation occur before any move request.
- Confirm makes one single-note request; decline makes none.
- Success refreshes the tree and continues through the same Chat/task.
- Editor/approval flows remain separate and unchanged.
- Stop, stale callbacks and history cannot start a late mutation.
- Uncertain outcomes and continuation failures are represented honestly.
