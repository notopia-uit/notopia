# Assistant note editing

The assistant searches existing notes, opens one authorized collaborative editor,
and proposes changes through the supported BlockNote executor.

```text
Prompt → authorized admission + one credit → model/tools
  → openNoteForEditing → browser waits for Hocuspocus sync
  → exact client results + live document context
  → applyDocumentOperations → exact acknowledgement → final response
  → Accept/Discard → separate Commit
```

## Boundaries

- One target note; attached notes are references. Indexed content may be stale.
- Workflow owns execution/waits, application PostgreSQL stores history, and Redis
  handles accounting. Continuations keep the original deadline/step budget and
  do not charge another credit.
- Only the initiating user with current write access can submit exact pending
  results or approval. Private hook handles never reach the browser.
- Stop prevents further work but does not discard suggestions or undo completed
  effects. Accept/Discard resolve the proposal; Commit publishes the document.
- Disconnect/navigation detaches local work. Saved history is display-only:
  no tool execution, restored editor fork or automatic pending-action replay.
  An unavailable browser wait expires at its original deadline.

## Where to read

- [Service setup and routes](../src/services/ai/index.md)
- [Execution and editor flow](../src/services/ai/flows.md)
- [API bodies and permissions](../../api/ai/README.md)
- [Workflow setup, drain and rollback](../src/services/ai/workflow-operations.md)
- [Tool/action extension rules](../../apps/ai/HOW_TO_ADD_TOOLS.md)

Verification uses real BlockNote/Yjs browser fixtures for review and collaboration,
plus a packaged backend test with real stores and controlled provider/gRPC servers.
Neither substitutes for external-provider cancellation or production rollout checks.
