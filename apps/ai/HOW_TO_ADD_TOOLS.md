# AI tools

Tools have individual factory files under `src/ai/tools/reads/` and
`src/ai/tools/browser/`. `tool-context.ts` carries authenticated
`userId`, the resolved billing `workspaceId`, service adapters, and the request abort signal.
Never accept the acting user or billing workspace from model arguments.

Register read factories explicitly in `create-tools.ts`. `createReadTools` supplies
assistant/editor reads; `createGeneralChatTools` additionally exposes workspace discovery.
`createAssistantTools` composes the complete assistant tool set: reads, the browser-only
open-note definition for writers, and only `applyDocumentOperations` once a target exists.
It rejects unsupported client tool names rather than allowing them to overwrite server
tools. The stream consumes this tool set unchanged and authorizes targets before exposing
pending calls.

Existing tools:

| Tool                     | Data source                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `listWorkspaces`         | Authorization gRPC; general chat only                                                         |
| `openNoteForEditing`     | Assistant-only browser handoff; live note/workspace/write authorization before exposing input |
| `searchNotes`            | Workspace-filtered Meilisearch, followed by live note checks                                  |
| `getNote`                | User-aware note metadata gRPC; not document content                                           |
| `getNoteWorkspace`       | User-aware note gRPC; restricted to the active workspace                                      |
| `readIndexedNoteContent` | Last committed search content, at most 20,000 characters, marked potentially stale            |

Use `tool()` from `ai`, bounded Zod schemas and `executeTool` from `tool-execution.ts`, which rechecks
read permission and sanitizes failures. Return `null` for missing/trashed records. Check the
note's live workspace before returning content; search data alone is not authoritative.
`workspace-note.ts` owns the shared scoped read lookup. `authorize-editing-target.ts`
owns write permission, live target validation and the one-note-per-task constraint;
it does not open the browser editor.
New data sources belong in top-level NestJS modules. Internal service calls use existing
gRPC contracts; adding a tool must not silently add dependencies on public REST endpoints.

The AI service merges server tools with the allowlisted BlockNote client editing tool.
Only `applyDocumentOperations` definitions are accepted and only for users with write
permission. These operations execute in the browser. Reuse BlockNote's exported integration
rather than copying its internal implementation. Additional editor tools, live document reads,
workspace trees and graphs require separate integration work when suitable contracts exist.

Tool choice remains automatic. `NOTOPIA_AI_MAX_STEPS` bounds the server-side loop; all steps
within one accepted generation consume one credit. A tool failure must not expose raw gRPC,
Redis, search-provider or model-provider errors to the client/model. Log details server-side.

Application-owned browser actions live in
`packages/ui/src/lib/assistant/actions/`. Add the action file and its explicit dispatcher
registration rather than putting input parsing or execution in `runner.ts`. The dispatcher
reserves exact call IDs before asynchronous work; the action must check its live fence
after awaits and before submitting output. Saved history is never an action queue.
`applyDocumentOperations` remains owned by the supported BlockNote bridge under
`assistant/editor/`; do not add a competing executor.

## Approval-required backend tools

No sensitive product tool is registered yet. `tests/fixtures/sensitive-tool.ts`
demonstrates native approval without enabling a real mutation. Selecting a product
tool and its retry-safe owning-service contract requires separate authorization.

For an explicitly approved future extension:

1. Add an individual backend factory with bounded input and a backend executor.
   Register it explicitly in `createAssistantTools`; do not accept a client-supplied
   definition for it or reuse an existing read/browser tool name.
2. Mark the definition with literal `needsApproval: true`. The current composition,
   buffering and execution guard deliberately recognize that literal. Function-based
   approval policies are not supported by this integration. Unmarked unknown names
   do not automatically require approval: registration is not automatic risk detection.
   Review registration explicitly; never assume a mutation becomes sensitive by name.
3. Keep authorization and target/version preconditions in the executor or owning
   service as well. The common approval guard rechecks the trusted workspace's live
   read/write access, exact stored tool input, call ID and bound application execution fence.
   It does not replace action-specific authorization or transactional idempotency.
4. Permit only one pending backend approval per model round. Multiple approvals or
   mixed approval/browser waits fail closed before actionable approval publication.
   The generic card displays the tool name and exact bounded JSON arguments.
   A real mutation needs a reviewed action-specific effect/target preview; do not
   invent one from arbitrary model text. Missing/oversized details disable approval.
5. Extend backend, real-store and browser tests. Count provider and executor starts,
   not merely successful HTTP responses. Cover denial, altered scope/input, revoked
   access, consumed/reversed decisions, cancellation, expiry and post-claim failures.

### Decision lifecycle

The model's native request is buffered until private World storage retains original
input/history, native approval/call IDs, cumulative steps and original deadline,
and application PostgreSQL checkpoints `awaiting-approval`. The segment releases capacity;
the run remains active and blocks a second admission.

The existing authenticated `POST .../sessions/:sessionId/runs` accepts the closed
decision `{ runId, taskId, approvalId, approved }`. The UI uses native
`chat.addToolApprovalResponse` and fenced automatic submission through its existing
transport. No dedicated approval URL, extra batch identifier or client history is needed.
Only the initiating user with current write access can decide. The server rebuilds the
native response from stored history, consumes the decision atomically and acquires a
continuation lease without another debit or deadline extension. Denial continues the
model without running the sensitive executor.

Identical consumed retries return `approvalAlreadyApplied`; opposite retries return
`approvalDecisionConflict`. Concurrent losers can also encounter a stale application
run before consumption. Neither response authorizes a second execution or automatic
retry. Stop/expiry fences queued work; it cannot undo an executor already started.
World, application PostgreSQL and accounting are not one transaction: failures after consumption terminate and
log compensation rather than replaying uncertain work. Single decision consumption
does **not** establish exactly-once external side effects. Stage 06 must provide the
selected owning service's idempotency/precondition contract before mutation retries.

Saved approval history is display-only. Approve/Deny authorizes a backend attempt;
Accept/Discard reviews browser proposals; Commit persists reviewed document changes.
Never connect these handlers or restore a pending coordinator from history.

### Workflow execution boundary

Workflow is now the sole assistant runtime. Both runtime and admission flags remain
disabled by default; operators must stop/drain old workers before enabling them.
The retired Redis task store must not be reintroduced as a parallel authority.

| Responsibility                                                                | Current owner                                                                                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Transcript, pending approval and consumed decisions                           | Workflow state/private streams and private hook resumption, preserving exact-call binding and replay fencing                    |
| Fixed deadline/cumulative steps and cancellation fence                        | Workflow original deadline/budget plus application execution fence and cooperative cancellation                                 |
| PostgreSQL session/run/messages and `awaiting-approval` projection            | Retain application history/ownership, with explicit workflow binding and cross-store reconciliation                             |
| Redis rate/concurrency/monthly accounting                                     | Retain accounting; a resumed decision still must not reserve another credit                                                     |
| Native Chat callback, runner coordinator and existing authenticated run route | Preserve the public boundary; authenticate/authorize before private workflow resume, never expose a hook token as authorization |

Do not run Redis and Workflow task state machines in parallel. Test recovery and document
uncertain side effects before cutting over; a framework's durable wait is not a
transaction across services.
