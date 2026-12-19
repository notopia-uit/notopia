# AI API

The assistant uses Workflow for execution, PostgreSQL for conversations and Redis
for accounting. Admissions are disabled by default; see
[Workflow operations](../../docs/src/services/ai/workflow-operations.md) before enabling them.

## Routes

Assistant paths share `/ai/workspaces/{workspaceId}/sessions/{sessionId}`.

| Method and path                        | Purpose                                     |
| -------------------------------------- | ------------------------------------------- |
| `POST /ai/editor/generations`          | Request-bound BlockNote generation          |
| `POST .../runs`                        | New prompt or native approval decision      |
| `POST .../runs/{runId}/client-results` | Exact pending browser results               |
| `POST .../runs/{runId}/cancel`         | Stop the initiating user's run; returns 204 |
| `GET .../runs/{runId}`                 | Display-only saved snapshot                 |
| `GET .../runs/{runId}/events`          | Revision-cursored replacement snapshots     |

Session CRUD and `GET .../messages` provide shared conversation history.
Legacy `POST /ai` and session `POST /messages` are removed.

## Request rules

- Bodies are strict objects, at most **512000 UTF-8 JSON bytes**. Gateway identity
  and path scope are authoritative; a workspace hint must match.
- New runs accept one user `message`, optional `noteId` and supported
  `toolDefinitions`. History is loaded server-side. Duplicate prompts and active
  session runs return 409 without another debit.
- Approval uses `{ runId, taskId, approvalId, approved }` on the same `/runs`
  endpoint. Only one backend approval may be pending per round. No tool input or
  replacement history is accepted.
- Browser results contain `taskId`, compatibility `token`, the complete `results`
  array and optional editor context. Results must match every pending call:
  `openNoteForEditing` returns `{ noteId, ready: true }`;
  `applyDocumentOperations` returns `{ status: "ok" }`.
- `taskId` equals the application run ID. The token is compatibility text, not a
  credential; private Workflow hooks never leave the server.
- One admitted generation costs one credit across all continuations. Its original
  deadline and cumulative step budget never reset.

Read access permits history/observation; write permits create/rename/send.
Continuation, approval and cancellation additionally require the original initiator
and exact run/pending context. Delete is a separate capability and rejects live runs.
Access is rechecked before execution.

Consumed approvals return `approvalAlreadyApplied` for the same decision or
`approvalDecisionConflict` for a conflicting decision; concurrent losers may receive
a stale-state conflict. Neither permits replaying an uncertain effect.

## Streaming and review

Generation and continuation return native AI SDK SSE. Assistant disconnect detaches
the reader; editor disconnect aborts its request. Explicit Stop fences the run but
does not undo completed effects, Accept/Discard or Commit.

Status/events and saved messages are **display-only**. Events replace the current
snapshot; they must never enter a tool executor or approval transport. The UI uses
history polling, not executable SDK reconnect. Reload does not restore editor forks.

Errors use safe JSON before headers and stream error parts afterwards. Common
statuses: 400 invalid input, 401 unauthenticated, 403 forbidden, 404 inaccessible
resource, 409 stale/conflicting state, 413 oversized body, 402 quota, 429 throttle,
and 503 unavailable dependency or paused admissions.

## Generated-code boundary

Run `nx gen api`, `nx lint api` and
`node --test api/ai/tests/contracts.test.mjs` after contract changes.
Use generated clients for JSON operations and the typed AI SDK transport for
generation/continuation. SSE operations have no React Query hooks.

Streaming controllers are specialized: generated Nest controllers do not implement
stream piping, authentication, validation or explicit 204 responses. Generated
DTOs/Zod schemas do not replace strict runtime validation. In particular, the
installed Zod generator omits `not: { const: false }`; handlers enforce `ready: true`.
