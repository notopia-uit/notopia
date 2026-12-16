# AI Tool Runtime 03 — Tools and Client Actions Design

**Status:** Implemented and verified 2026-12-15 under separate Stage 03 authorization.
Stage 01 remains no-go; this extraction retains the existing SDK 6/Redis runtime.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-03-tools-actions.md).
**Depends on:** Stages 01–02.

## Required separation

Each backend tool has its own definition/executor file. Each application-owned browser action has its own handler file. A short typed composition function connects them; neither backend nor frontend grows a central switch containing all tool logic.

Backend layout under `apps/ai/src/ai/tools/`:

```text
tool-context.ts
tool-execution.ts
create-tools.ts
reads/search-notes.ts
reads/get-note.ts
reads/get-note-workspace.ts
reads/read-indexed-note-content.ts
reads/list-workspaces.ts
browser/open-note-for-editing.ts
```

Future authorized mutations belong under `mutations/`, not inside `custom-tools.ts`. No mutation implementation is selected by this stage.

Browser layout under `packages/ui/src/lib/assistant/`:

```text
runner.ts
protocol.ts
transport.ts
actions/client-action.ts
actions/execute-client-actions.ts
actions/open-note-for-editing.ts
editor/editor-session.ts
editor/blocknote-bridge.ts
```

The file move is secondary to ownership. `runner.ts` coordinates lifecycle, not note-opening internals or tool-specific parsing. `open-note-for-editing.ts` validates the target, opens the authorized session, awaits synchronization and submits only its matched result.

## Interfaces

- `ToolContext`: server-derived actor/workspace, clients, abort signal and, when needed, trusted run/call identity. Model input cannot replace these.
- Tool factory: constructs one SDK tool from context. `create-tools.ts` explicitly composes the allowed tool set for editor versus assistant.
- Execution guard: cancellation and live permission checks, safe logging/error propagation; action-specific write checks remain explicit.
- Client action handler: declared tool name, input parsing, execution with an abort/fence context and exact correlated result.
- Dispatcher: invokes only live recorded application-owned actions once. Reject unknown, malformed, duplicate, stale or mismatched calls.

These names describe application contracts, not an invitation to build a generic plugin framework.

## BlockNote boundary

`applyDocumentOperations` remains delegated to supported BlockNote APIs. Do not reimplement it as a competing document executor. Keep the bridge's fork/review model, abort/revision guards and protections against executing previous tool parts during continuation.

Preserve Stop leaving already-applied suggestions for Accept/Discard; disposal discards/closes as currently intended. Never implement Discard by restoring a whole-document snapshot, which could remove collaborators' edits.

## Security and behavior parity

Reads retain live workspace/trash/access checks after indexed search hits, bounded query/limit/content, and explicit committed-index staleness. `listWorkspaces` remains general-chat-only. Browser tool definitions and target authorization are not trusted because a model emitted them.

Saved transcripts remain render-only. Reopening history must not dispatch pending actions, restore continuation secrets, or reconstruct a live editor fork.

## Exit

Adding an application-owned action means adding its file and a small registration entry, not editing runner execution logic. Existing tools retain names, schemas, results and safety behavior unless a reviewed compatibility change requires otherwise.
