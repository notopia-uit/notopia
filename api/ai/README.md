# AI contracts and implementation status

Session CRUD/history and `POST .../sessions/{sessionId}/messages` are implemented,
as is the multiplexed `POST /ai` transport. The four responsibility-specific
routes below have specialized handlers and migrated browser callers after Stage 02
Tasks 2–3. Stage 01's production compatibility gate remains no-go;
this separately authorized work does not approve a Workflow cutover.

## Responsibility-specific routes (Stage 02)

Run paths share `/ai/workspaces/{workspaceId}/sessions/{sessionId}`.

| New operation                | Route                                  | Existing code path it replaces                                        |
| ---------------------------- | -------------------------------------- | --------------------------------------------------------------------- |
| `createAiEditorGeneration`   | `POST /ai/editor/generations`          | `POST /ai` editor branch → `streamBlockNoteChat`                      |
| `createAiSessionRun`         | `POST .../runs`                        | POST session messages → `streamSessionRequest` → new-task preparation |
| `submitAiClientActionResult` | `POST .../runs/{runId}/client-results` | `POST /ai` with `action=continue` → continuation preparation          |
| `cancelAiSessionRun`         | `POST .../runs/{runId}/cancel`         | `POST /ai` with `action=cancel` → task cancellation                   |

The existing POST endpoints remain compatibility adapters for external callers and
regression tests; current in-repository UI transports no longer use them. Audit
remaining consumers before their Stage 05 removal. GET session messages remains
the history API. Unsaved assistant entry lazily creates an authorized session on
its first prompt, sharing one creation promise and reusing the session on subsequent
prompts. Construction and StrictMode mount do not create sessions. It never sends
client history as authoritative state. No approval, status or
events route is introduced here. Stage 02 still aborts on disconnect; durable
detach/reconnect is Stage 05.

### Request and response decisions

- All new request bodies are closed objects and capped at **512000 UTF-8 JSON
  bytes**, independently of field limits. Optional `X-Workspace-Id` must agree
  with path/resolved context. Authentication supplies identity, never the body.
- Editor generation accepts existing bounded editor messages, note/workspace
  context and supported tool definitions, not `assistantMode` or task actions.
  The final message must contain a nonblank user prompt; remote files are rejected.
- Admission accepts the existing `SendAiSessionMessage`: one new user message,
  optional note context and supported definitions. It loads server history and
  preserves one active run, duplicate-prompt rejection, one debit, fixed budget
  and failed-startup compensation.
- **Batch semantics:** `runId` identifies the generation, the existing one-shot
  token binds the current continuation, and each `toolCallId` identifies an
  expected result. No extra public action/batch ID is required. Preserve the
  existing transient `data-assistant-continuation` proof and
  `data-assistant-task` binding; issue a fresh token at each suspension.
- Results accept `taskId`, a one-shot `token`, the exact complete `results` array
  (1–20 unique call IDs), and optional recorded note/editor context. No partial
  accumulation or replacement messages. `openNoteForEditing` returns exactly
  `{ noteId, ready: true }`, matching the recorded target;
  `applyDocumentOperations` returns exactly `{ status: "ok" }`.
  Schema validation is not a substitute for matching recorded calls and
  rechecking live access. A stale/replayed claim is 409 with no generation/debit;
  successful resumption streams without another credit debit or budget extension.
- Cancellation accepts `{ taskId }`, returns **204 with no body**, and is
  idempotent for the matching authorized terminal run without rewriting its
  outcome while its matching task proof is still valid. Write/initiator checks
  still apply on retries; task mismatch, expiry or unavailable proof is 409.
  It does not undo completed effects or replace Accept/Discard or Commit.
- Editor/admission/results return AI UIMessage SSE (200). Before headers, errors
  use the shared safe JSON error shape; after headers, failures use safe stream
  error parts. Invalid input/context is 400, unauthenticated is 401, forbidden
  access/another initiator is 403, and inaccessible or cross-workspace resource
  IDs are 404. Admission conflicts and stale/mismatching task claims are 409;
  oversize is 413. Generation allowance failure is 402; generation/continuation
  throttling is 429. Internal/dependency failures are 500/503. Continuation and
  cancellation do not reserve another generation credit.

## Native approval contract and flow (Stage 04 Tasks 1–4)

`POST .../sessions/{sessionId}/runs` accepts exactly one of two closed bodies:

- Existing `SendAiSessionMessage` for new-prompt admission, unchanged.
- `SubmitAiApprovalResponse`:
  `{ runId, taskId, approvalId, approved }`.

The approval ID is a native SDK ID, nonblank and bounded to 200 characters.
One decision addresses one pending backend tool approval. Server and runner
permit only one pending approval per round and reject unexpected multiplicity rather
than silently selecting one. Browser-result batches are unchanged.
Request size remains 512000 UTF-8 JSON bytes.
Neither tool input nor history, identity, document state or workspace overrides are
accepted. The existing transport extracts a fresh native decision only when the
runner retains the matching live task/session and owns automatic submission;
no separate approval endpoint or transport was added.

The controller dispatches approval to `AssistantApprovalService`, never admission,
and binds the gateway user and workspace/session path. It checks live write access,
initiator and exact pending call, consumes one decision atomically, and reconstructs
the native response from server-owned history. Missing/stale state fails closed.
Continuation uses a lease, not another admission or debit. Sensitive executors recheck
live access and Redis cancellation/revision fencing immediately before execution.
Backend tests exercise native SDK streaming with real Redis/PostgreSQL and a
deterministic sensitive test tool. Real Chat/HTTP and React-hook browser fixtures
verify automatic decisions, repeated rounds and Stop fencing. Approval cards now
render bounded plain-text previews and exact arguments, with live-only native
Approve/Deny controls and display-only history. They do not accept, discard or commit
editor proposals. Stage 04's scoped verification is complete, including 196 real-store
tests with zero skips. No sensitive product tool, Workflow adoption or production
rollout is enabled by that result.
The legacy `POST .../messages` alias remains new-prompt-only.

Exact pending ownership, live write permission and the original deadline are checked
before the atomic claim.
Identical consumed submissions return stable `409 approvalAlreadyApplied`;
conflicting decisions return `409 approvalDecisionConflict`, with no second execution.
No retry replays a live stream or uncertain tool side effect.
Single-consumption approval is not exactly-once mutation execution. A concurrent
loser may instead receive a stale-run conflict before claiming; neither case permits
automatic retry of an uncertain side effect. No production mutation is registered.
Generated Zod validators strip unknown properties;
strict runtime parsing is authoritative for mixed bodies, scope and byte bounds.

## Permission cases

Use existing `GetUserWorkspaceItemPermissions` capabilities, not role names.
Recheck access on every request and tool execution; derive identity from the
gateway, never from message metadata.

| Operation                       | Required capability | Additional condition                                                  |
| ------------------------------- | ------------------- | --------------------------------------------------------------------- |
| List/read sessions and messages | read                | Workspace-scoped lookup                                               |
| Create/rename/send              | write               | Send also requires AI allowance                                       |
| Continue/cancel durable task    | write               | Original initiating user; matching workspace/session/run/task binding |
| Continue durable task           | write               | Valid one-shot token and unique, validated pending tool results       |
| Delete                          | delete              | No live run; delete does not grant cancel/takeover                    |

Handler/caller verification cases for the remaining Stage 02 tasks:

- Reader sees shared history and attribution, but cannot create/rename/send.
- Writer can send but cannot delete without delete capability.
- Delete-only user can delete an idle session but cannot cancel an active run.
- A second writer cannot send during an active run or continue/cancel its owner's task.
- Missing membership and authorization outages fail closed; cross-workspace IDs
  cannot read or mutate history.
- Duplicate message IDs, stale rename versions, active-run sends/deletes, expired
  and replayed continuations fail without a new model call or credit debit.
- Client-supplied history, authorship, assistant/tool output, arbitrary custom
  parts and remote files are rejected by the durable send contract.
- At least one nonblank text part is required. Attached note IDs and editor
  targets are independently authorized; note names are untrusted display labels.
- Disconnect, failure and lease expiry leave safe partial/interrupted history,
  never an executable restored editor task.

## Service ownership

- `EditorGenerationService` owns editor preparation, billing/reservation and streaming.
- `AssistantAdmissionService` owns admission, authoritative history and new-generation
  reservation/start sequencing. `createRun` accepts one new prompt in a saved session;
  `createFromConversation` handles the already-loaded history and legacy sessionless
  conversation input, without editor-mode flags.
- `AssistantResultsService` owns one-shot claim, exact pending-output validation and
  continuation leases through `resumeRun`; it does not debit another generation.
- `AssistantCancellationService` owns live permission checks and task/run cancellation.
- `AssistantApprovalService` owns authorized decision consumption, server-history
  reconstruction, continuation leases and post-claim compensation. SDK streaming
  persists Redis pending state and the PostgreSQL checkpoint before publishing
  actionable approval chunks. Tool execution remains guarded separately.
- `AssistantRuntime` contains the existing Redis-backed model loop, checkpoints,
  handoff and startup-failure compensation. Its `stream` takes prepared task/binding,
  release callback and authorized tool context, not HTTP bodies or preparation
  callbacks. Admission and results explicitly prepare work before calling it.
  It does not adopt Workflow.
- `AiRequestContext` shares workspace resolution and trusted tool context;
  `AiStreamResponse` shares timeout/disconnect/piping behavior.

The new controllers call their responsibility owners directly. Only legacy
`POST /ai` uses the small `AiService` compatibility dispatcher. Legacy session
message POST calls admission directly. Run lookup now reports missing scoped
runs as 404 and another initiator as 403; stale run state remains 409.

## Transport and generation boundaries

`nx gen api` generates the joined client and AI NestJS server package.
`nx lint api` validates all surfaces. Scalar already renders the joined spec, so
the AI surface appears there without adding a duplicate source; its watch target
is registered in `apps/api-web/project.json`.

The generated NestJS CRUD controller can use `AiSessionApi`. Streaming has
separate `AiSessionStreamApi`, `AiEditorStreamApi` and `AiRunStreamApi` contracts
because the stock generator returns
`string | Promise<string> | Observable<string>` and does not implement AI SDK
stream piping, abort handling, status selection, authentication or validation.
Keep specialized stream controllers, as with existing `AiController`, rather
than mounting generated streaming controllers. Generated DTOs are types, not
runtime validators. Cancellation implementations must explicitly set 204 as well;
the generated POST controller does not set that status. CRUD implementations must
also explicitly set 204 for delete
and validate cursor/limit query values.

Generated SDK methods recognize SSE, but they are not the AI SDK UIMessage
transport. Use specialized typed stream transport for sends and continuations.
New cancellation is non-streaming and retains its generated SDK/React Query
mutation; ordinary JSON operations should use generated clients. The legacy
mixed `POST /ai` operation still needs specialized handling, including its 204
cancellation response. React Query hooks are excluded for the mixed legacy
operation and all four SSE operations, not for new cancellation.
The operation-classification hook in
`api/openapi-ts.config.ts` avoids the installed generator's SSE mutation-hook
symbol-resolution failure without removing stream types or SDK methods.

Legacy continuation `sessionId`/`runId` must be supplied together. JSON Schema expresses
this with `dependentRequired`; application validation must enforce it too because
generated TypeScript interfaces do not express this constraint. Durable tasks
require both; stateless tasks omit both. Never persist tokens, live document
snapshots or unsanitized provider errors. Total request size is capped at 512000
UTF-8 JSON bytes, independently of individual field limits.

The supported open-note output is a boolean constrained by `not: { const: false }`.
The installed Nest generator turns a direct boolean enum/const into invalid
TypeScript, so this equivalent JSON Schema form avoids that defect. The generated
Zod validator currently omits `not`; generated object validators also do not
replace strict handler validation. Handlers must explicitly reject `ready: false`,
unknown body fields, duplicate/missing pending calls, nonblank-text violations and
oversize JSON. No schema workaround loosens the authoritative true-only contract.

After generation, run `node --test api/ai/tests/contracts.test.mjs` for contract
shape, generated stream/JSON classification and payload checks. These tests
record the validator limitation; they do not establish handler authorization,
atomic one-shot claims, idempotent terminal cancellation or model execution.
