# Assistant tool approval — implementation plan

**Status:** Backend and frontend implemented and locally verified. Live-stack
Redis/PostgreSQL and authenticated-provider verification remain outstanding.

The user selected approval for **all server tools exposed to assistant tasks**,
then confirmed assistant-only scope. Editor generation remains unchanged.
No dependencies, versions, Workflow components or database migrations are added.

## Goal

Add native AI SDK v6 server-tool approval to workspace assistant chat, following
the [human-in-the-loop cookbook](https://ai-sdk.dev/cookbook/next/human-in-the-loop).
Include backend enforcement and frontend Approve/Deny controls. Keep the existing
assistant task, accounting, browser editing and saved-session architecture.

No Workflow, dependency upgrades, replacement agent loop or new orchestration
framework.

**Dependency constraint:** Add no libraries and change no dependency versions.
Use the installed AI SDK v6, NestJS, Zod, Redis and existing persistence/UI
facilities. Do not edit manifests, the workspace catalog or the lockfile for this
feature. Generated API output is an expected change, not a new dependency.

## Scope and endpoint responsibilities

This changes the **assistant feature**, not only its initial HTTP endpoint.

| Endpoint                                                        | Responsibility in this plan                                                                    |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `POST /ai/editor/chat`                                          | Unchanged; no approval policy added to in-editor generation                                    |
| `POST /ai/assistant/chat`                                       | Starts a browser-memory assistant task; may emit native approval requests                      |
| `POST /ai/workspaces/:workspaceId/sessions/:sessionId/messages` | Starts a saved-session assistant run; same approval behavior                                   |
| `POST /ai/assistant/approval`                                   | Proposed new, explicit route for approve/deny decisions; returns the next assistant SSE stream |
| `POST /ai/assistant/continue`                                   | Remains browser-tool result submission, not approval submission                                |
| `POST /ai/assistant/cancel`                                     | Existing cancellation also works while waiting for approval                                    |
| Session/history reads                                           | Render stored approval outcomes without restoring actionable decisions                         |

The proposed approval route accepts task/workspace identity, the existing one-shot
continuation credential, paired session/run IDs when applicable, and bounded native
approval decisions. It does not accept replacement messages, tool inputs, tool
outputs or a new prompt. Finalize its schema in the API spec before implementation.
Approve and deny are two decisions on the same resource, not separate endpoints.

## What comes from the cookbook

- Selected server tools use `needsApproval` while retaining their server `execute`.
- The response includes native `approval-requested` tool parts.
- The first response ends; it does not hold an HTTP connection open for the user.
- The frontend uses `addToolApprovalResponse` to record a decision.
- A subsequent request supplies that decision and resumes model/tool processing.

## What the application must retain

The cookbook is not a replacement for application authorization or task ownership:

- Keep server-owned task messages and exact pending approval/tool-call identities.
- Check initiating user, workspace access, session/run ownership, deadline and
  pending identities; recheck tool permissions at execution.
- Atomically consume the existing one-shot credential once. Reject duplicate,
  mismatched, stale or foreign submissions without executing a tool.
- Append validated decisions to the server transcript; do not trust client history.
- Resume the same application task/run, with one original credit, unchanged
  deadline and cumulative step limit. Do not create another prompt or reservation.
- A waiting approval is not a completed run. Cancellation and expiry remain active.
- Saved history is render-only, including for another workspace member.

Keep application adaptation small and local. Reuse the current Redis claim/revision
mechanism rather than introducing another credential or approval storage service.
Start with the existing persisted `awaiting-client` run status for any user/browser
wait, distinguishing approval from browser results in pending task data. Do not add
a new database status, migration or table unless a concrete requirement warrants
review first.

## 1. Confirm the tool policy and request contract

- [x] Choose the initial server tools that require approval, with the user:
      `searchNotes`, `getNote`, `getNoteWorkspace`, `readIndexedNoteContent`.
      `listWorkspaces` remains excluded from assistant assembly.
- [x] Confirm the proposed `/assistant/approval` route and its bounded decision
      schema. Keep approval IDs and tool-call IDs supplied by the SDK.
- [x] Specify complete pending-set validation, including more than one approval
      and any response containing both approval and browser-tool parts. No call
      may be silently dropped, executed twice or implicitly approved.
- [x] Set the UI policy: explicit submission after all decisions for the pending
      approval set are recorded, with one in-flight submission. Do not combine
      manual sending with automatic sending for the same decision.

**Gate:** Agree on tools and contract before writing feature code. If mixed pending
calls require broader orchestration than adapting existing pending-task handling,
explain the concrete issue and ask before expanding the design.

## 2. Backend: native approval with existing task ownership

Primary files:

- `apps/ai/src/ai/tools/custom-tools.ts` and selected tool factories
- `apps/ai/src/ai/ai.controller.ts`
- `apps/ai/src/ai/chat-request.dto.ts`
- `apps/ai/src/ai/ai.service.ts`
- `apps/ai/src/ai/assistant-stream.ts`
- `apps/ai/src/ai/assistant-task.types.ts`
- `apps/ai/src/usage/assistant-task.service.ts` and task scripts
- Session run/checkpoint/transcript code where waiting and saved parts are handled

Tasks:

- [x] Add the approval request/response contract under `api/ai/` first.
- [x] Add a purpose-specific controller/parser/service entry point for decisions.
- [x] Apply the agreed approval policy only when constructing assistant server
      tools. The editor currently shares `createCustomTools`; do not enable
      approval globally in that shared factory.
- [x] Detect native approval requests, retain their server transcript and pending
      identities, and suspend instead of completing the task.
- [x] Save waiting state before publishing a credential. Never persist that live
      credential in shared session history.
- [x] Validate and claim approval submissions through the existing task authority;
      merge only the exact validated decisions into server messages.
- [x] Let the SDK execute approved tools or process denial. Do not replace native
      approval with a hand-written tool execution loop.
- [x] Keep browser-only continuations separate; preserve checkpoints, leases, deadline, quota and Stop.
      Approval submission must not require a live editor for a read-only tool.
- [x] Regenerate API code with `nx gen api`; preserve specialized SSE transports.

### Backend request contract

Proposed route: `POST /ai/assistant/approval`.

| Field                   | Validation                                                                |
| ----------------------- | ------------------------------------------------------------------------- |
| `workspaceId`, `taskId` | Required UUIDs                                                            |
| `sessionId`, `runId`    | Optional UUIDs, supplied together                                         |
| `token`                 | Existing one-shot credential, 32–200 characters                           |
| `decisions`             | 1–20 unique approval decisions, covering exactly the pending approval set |
| `decisions[].id`        | SDK approval ID, non-empty, at most 200 characters                        |
| `decisions[].approved`  | Required boolean, never coerced from a string                             |

Use a strict request object and strict decision objects, with the existing
512,000-byte request limit. Do not add `action`: this new route already identifies
the operation. Existing browser continuation/cancellation bodies keep their current
fields for compatibility.

Accept no messages, tool names, inputs, outputs, document state or tool definitions
on this route. Resolve each approval ID to the tool call and input already stored
on the server. The caller cannot choose which tool a decision authorizes.
An optional denial reason is not necessary for the first implementation.

Successful submissions return HTTP 200 AI SDK SSE, including another backend-tool
approval request if necessary. They never return a browser handoff or new prompt/run admission.

| Failure                                                              | Response before SSE starts                        |
| -------------------------------------------------------------------- | ------------------------------------------------- |
| Malformed body, duplicate IDs, incomplete/extra/wrong approval IDs   | 400                                               |
| Missing gateway identity                                             | 401                                               |
| Current workspace/tool access denied                                 | 403, preserving existing session privacy rules    |
| Missing/inaccessible saved session                                   | Existing session 404 behavior                     |
| Missing, expired, consumed, cancelled or wrong-owner task/credential | 409 with the existing safe task-conflict behavior |
| Request too large                                                    | 413                                               |
| Existing throttle/concurrency restriction                            | 429                                               |
| Dependency unavailable                                               | Existing normalized 503                           |

Use existing safe error conventions and do not disclose whether another user's
task exists. Once SSE begins, use existing normalized stream errors and terminal
cleanup rather than attempting to change the HTTP status.

### Backend state and metadata

Keep Redis task state `running` / `awaiting-client` and existing terminal states.
Keep the PostgreSQL run status `awaiting-client` for both approval and browser
waiting. No database migration or new run-status enum is planned.

Extend pending task records to distinguish:

- **Server approval:** SDK approval ID, tool-call ID, tool name and stored input.
- **Browser result:** Existing tool-call ID, tool name and stored input.

Resolved approval decisions live in the retained native tool parts, not a second
decision ledger. Keep browser outputs separate from approval decisions; an
approval must never satisfy `applyAssistantResults`.

Publish live approval handoff metadata as a dedicated transient
`data-assistant-approval` part containing the existing task credential, original
expiry and expected approval IDs. Keep task/session/run identity in the existing
task metadata. Do not emit `data-assistant-continuation` until browser work is
actually ready to proceed. This prevents the current runner from treating an
approval request as an instruction to open/edit a note.

Save waiting messages/status and suspend Redis before exposing the live
credential. On checkpoint/suspension failure, stop and follow existing task
invalidation/compensation; do not report a successful handoff.

### Decision processing order

1. Parse/bound the request and resolve authenticated workspace context.
2. Recheck access. For saved sessions, use existing session authorization,
   reconciliation and revision-fenced resume behavior.
3. Claim the existing Redis task atomically using owner, task and credential.
   Only one concurrent request may claim it; do not create another admission.
4. Validate the exact pending approval set against the claimed server task.
   Reject duplicates, omissions, unrelated IDs and a browser-only pending task.
5. Merge decisions into a copy of the stored native tool parts. Keep tool inputs
   and previous messages untouched. Never call a tool's `execute` in this handler.
6. Persist validated decisions/checkpoints before permitting SDK continuation.
   Recheck an existing target if relevant; a read-only approval needs no editor.
7. If no browser results are outstanding, acquire the existing continuation lease
   and call the existing assistant streaming path with server-owned messages.
   Do not reserve another credit or reset task limits.
8. Let the SDK process approval/denial. Keep tool-level access checks in `execute`.
   Save new output, another waiting handoff, or the terminal outcome as usual.

Validation after an atomic claim can consume a malformed submission's credential.
Fail that claimed task safely through the existing cleanup path; do not restore
the credential or silently retry. Before a successful claim, a rejected request
must not terminate someone else's task or a task already claimed by another
request. Keep cleanup conditional on the claim and its revision.

### Multiple approvals; browser integration deferred

For several approvals, collect the whole set and claim/submit it once. Decisions
may differ per call: approving one does not approve the others.

The user subsequently narrowed this feature to backend approvals only.
Remove mixed-batch handoff and zero-step ticket rotation. Mixed approval/browser
batches fail closed without publishing a continuation ticket, and approval
resumption exposes backend tools only. The existing browser-only continuation
feature remains separate and unchanged. Adding browser integration to approvals
requires a later request.

### Persistence, failure and accounting boundaries

- Extend `session-transcript.ts` deliberately: its current sanitizer retains tool
  state/input/output but not approval metadata. Preserve only bounded native
  approval fields needed for display; continue stripping credentials and snapshots.
- Keep unresolved approvals and denied/no-output calls out of new-prompt model
  history. Historical parts are not a source of executable pending work.
- Keep the Redis original deadline/TTL and PostgreSQL admission lease deadline.
  Charge only actual model steps, not time spent waiting or recording decisions.
- Preserve the current no-refund rule for uncertain started generation. A decision
  submission does not create another monthly credit reservation.
- Claiming a credential prevents duplicate submissions; it is not a distributed
  exactly-once transaction across Redis, PostgreSQL and tool dependencies.
  On a crash or uncertain response, do not automatically replay tool execution.
  Use existing cancellation/expiry/reconciliation and show the failure clearly.
- No database transaction stays open over Redis, model or gRPC work.
- Retain revision fencing so cancellation, deletion or expiry wins over late
  checkpoints. Log compensation failures with safe task context, without secrets.

### Backend delivery sequence

1. Finalize the initial gated-tool subset and the proposed contract above.
2. Add source API schemas/path and generate contracts. Add parser/HTTP routing
   tests, including rejection on editor/chat and browser continuation routes.
3. Extend pending task types and add atomic claim, mixed-batch rejection,
   positive-step budget and wrong-owner/expired/cancelled regression tests.
4. Add assistant-only approval policy, stream detection and decision service
   handling. Prove approve/deny with a deterministic model and execution counter.
5. Extend transcript sanitization/checkpoints and saved-session integration tests.
6. Implement and verify frontend controls for backend-tool approvals.
   Do not activate gated production tools before the UI
   can submit their decisions.

Tool selection and the route are implemented as recorded below. Browser integration
with approvals is explicitly deferred.

## 3. Frontend: display and submit approval decisions

### Cookbook behavior versus application integration

| Frontend change                                                    | Source                                                |
| ------------------------------------------------------------------ | ----------------------------------------------------- |
| Show Approve/Deny for native `approval-requested` parts            | Cookbook                                              |
| Record the choice with `addToolApprovalResponse`                   | Cookbook                                              |
| Send another request and display tool/model output                 | Cookbook                                              |
| Send a bounded decision body to the proposed approval endpoint     | Application: explicit routes and server-owned history |
| Include task identity and the existing one-shot credential         | Application: existing task ownership                  |
| Coordinate decisions with the existing runner and browser handoffs | Application: one Chat and one active task             |
| Keep Stop available and prevent conflicting prompts while waiting  | Application: existing task deadline and lifecycle     |
| Render historical decisions without actionable buttons             | Application: shared, render-only saved history        |

**Submission policy:** An Approve/Deny click records one choice. Once all pending
approvals have a choice, the runner explicitly submits the set once; no separate
Submit button is required. There is no automatic-send predicate competing with
that runner submission. This is an application choice, not a cookbook requirement.

### User-visible flow

1. The user sends a prompt through either assistant entry point.
2. A gated server tool produces an approval request without executing. The stream
   ends, but the application task remains waiting.
3. The assistant shows the tool name, relevant input and Approve/Deny. Other
   workspace members and restored history do not get actionable controls.
4. Each click records a decision. With the complete set recorded, the controls
   disable and the runner submits once using the existing task credential.
5. The backend validates/claims the pending set and resumes using server messages.
   Approved tools may execute; denied tools do not execute. The SDK produces the
   next assistant response.
6. The task can finish, request another approval, or hand off an existing browser
   tool. Browser results still use `/assistant/continue`; document review still
   uses Accept/Discard and a separate Commit.

While waiting or submitting, Stop remains available and a new prompt cannot
replace the active task. Expiry or cancellation makes its controls inactive.
A network failure after submission must not automatically replay the credential:
show the uncertain/failed state and use existing reconciliation behavior rather
than promise resumability or tool rollback.

Primary files:

- `packages/ui/src/components/assistant-view.tsx`
- `packages/ui/src/hooks/use-assistant-chat.ts`
- `packages/ui/src/lib/assistant-transport.ts`
- `packages/ui/src/lib/assistant-protocol.ts`
- `packages/ui/src/lib/assistant-runner.ts`
- `packages/ui/src/lib/assistant-history.ts`
- Saved-session UI only where it presents waiting state/history

Tasks:

- [x] Render native approval-requested parts as tool-specific, accessible
      Approve/Deny controls; show safe relevant input and pending/resolved state.
      Render text normally rather than filtering approval parts out of messages.
- [x] Record decisions using `addToolApprovalResponse`, then explicitly submit
      the complete decision set through the approval route once.
- [x] Extend the transport to send only identity/credential/decisions, not the
      browser's full message history. Leave prompt and browser-result routing intact.
- [x] Adapt runner state so waiting for approval does not finish the task, start
      editor review, permit a conflicting prompt or disable Stop.
- [x] Reuse the existing Chat instance. Coordinate submission through the runner;
      do not create a second Chat or introduce competing auto-send behavior.
- [x] Prevent duplicate clicks/submissions. Show denial, expiry, cancellation and
      failed submission clearly; do not blindly retry an uncertain consumed claim.
- [x] Show saved approval requests/outcomes without active controls or replay.
- [x] Leave in-editor generation, editor Accept/Discard and separate Commit
      semantics unchanged. Tool approval is not permission to commit a document.

## 4. Verification

Use deterministic model fixtures and existing task/session test infrastructure.
No live provider or paid quota is needed for automated approval tests.

| Claim                             | Evidence                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Approval gates execution          | Stream emits a request with zero executions; approve executes once; deny executes zero times and continues               |
| Submission is scoped and one-shot | Duplicate/concurrent decisions, wrong owner/workspace/call, expired/cancelled tasks and lost permissions execute nothing |
| Task invariants survive waiting   | Same task/run, one credit, original deadline, cumulative steps and cancellation; no premature completed run              |
| Both assistant entry points work  | Browser-memory and saved-session prompt → approval → decision → final output                                             |
| UI and transport agree            | Native controls, exact approval URL/body, one send per pending set, no replacement history                               |
| Browser editing remains separate  | Existing open-note/apply-operations continuation and Accept/Discard/Commit regression tests                              |
| History cannot execute            | Reload/shared-session history has no actionable approval or tool replay                                                  |
| Editor path is unaffected         | Shared factory/editor transport regression test with no new approval gating                                              |

- [x] Add backend HTTP/parser, stream, task claim and session persistence coverage
      for the approval contract and invariants above.
- [x] Add frontend control/transport/runner coverage, including multiple pending
      approvals and mixed-batch rejection.
- [ ] Run the existing Redis/PostgreSQL integration tests when their dependencies
      are available; report skips as limitations, not evidence of persistence safety.
- [x] Verify rendered approve, deny, Stop and saved history in the deterministic
      browser fixture; rerun the existing real-editor handoff fixture.
- [x] Run `nx lint ai --fix`, `nx lint packages/ui --fix`, `nx lint api`.
- [x] Run AI/UI tests and AI/UI/web typechecks. Add web lint/tests if web code changes.
- [x] Run `git diff --check`.

## 5. Documentation and completion

- [x] Update service endpoint/flow docs and `apps/ai/HOW_TO_ADD_TOOLS.md`.
- [x] Document selected tool policy, waiting behavior, decision endpoint and the
      distinction between approval, browser-tool completion and editor review.
- [x] Report modified endpoints, frontend behavior and verification limitations.

Done means the assistant can request a decision, enforce it server-side while
preventing duplicate submission/execution within its existing task, and present a clear frontend response, without
changing the in-editor AI flow or reintroducing Workflow.

## Delivery and verification limits

The user authorized backend implementation and explicitly selected all assistant
server tools, excluding editor generation. The source contract and generated
outputs now include `/ai/assistant/approval`. Shared factories are unchanged;
assistant assembly applies the approval policy.

Verification:

- `nx gen api` and `nx lint api`: pass.
- AI typecheck and `nx lint ai --fix`: pass.
- AI tests after removing browser integration: 146 pass; 36 Redis/PostgreSQL-dependent tests skipped.
- UI typecheck and tests with frontend approval coverage: pass (57 tests).
- Web typecheck: pass.
- `git diff --check`: pass.

The SDK mock-provider tests exercise all exposed server tools, native approve/deny,
different decisions within a batch, owner/expiry/access checks, exact pending IDs,
single-claim rejection, retained history, failed persistence and one-credit
continuation. Mixed-batch handoff was subsequently removed at the user's request;
regressions now check rejection instead. Zero-step suspension is no longer allowed.
The infrastructure-dependent suites remain required before deployment.

The user subsequently authorized frontend completion. Native controls record local
choices on the existing Chat; the runner waits for the complete pending set and
sends one decision-only request. Stop, disposal and the original deadline disable
decisions and cancel the live task. Failed submissions are not automatically replayed.

Frontend evidence:

- Real SDK Chat/runner tests cover partial and concurrent choices, duplicate clicks,
  blocked conflicting prompts, Stop/disposal, expiry, uncertain responses and inert history.
- Transport tests verify the exact approval URL, authentication and body whitelist
  for browser-memory and saved-session requests.
- Firefox fixture `packages/ui/tests/browser/assistant-approval.html` exercises the
  actual AssistantView, shared hook/runner and transport with deterministic SSE
  responses: native controls, input display, local choices, one batch, denial, Stop
  and render-only saved approval requests.
- The existing real BlockNote/Yjs editor fixture passes, including Accept/Discard,
  collaborative changes, browser continuation and saved-history safeguards.

Logs are under `tmp/ai/approval-{complete-checks,frontend-lint,browser-results,editor-browser-regression}.log`.
Browser responses are fixtures, not a live authenticated backend/provider. They do
not establish real Redis/PostgreSQL durability, live gateway authentication or Commit
RPC behavior. No dependencies, versions, migrations or Workflow components changed.
