# AI Tool Runtime 04 — Native Approval Implementation Plan

**Status:** Tasks 1–6 complete on 2026-12-16. Stage 04 passes for the separately authorized SDK 6/Redis implementation: the final real PostgreSQL/Redis suite passed 196 tests with zero skips, including strengthened concurrent submissions and executor fencing. Unchanged browser/build evidence is explicitly scoped below. No sensitive product tool or Workflow adoption; Stage 01 remains no-go.
**Goal:** Native user approval through the existing chat/run transport, with secure continuation and independent editor review.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-04-approval-design.md).
**Depends on:** Stages 02–03 complete. Stage 01 remains no-go; resolve it or obtain separate authorization for SDK 6/current-runtime implementation.
**Architecture:** SDK-native request/response, existing run route, server-owned pending state and runner-owned lifecycle.
**Stack:** Retained SDK 6, NestJS, PostgreSQL application history, Redis task/accounting authority, existing shared Chat/BlockNote integration.

## Decisions and constraints

- No dedicated approval endpoint/controller or separate approval transport.
- UI calls `addToolApprovalResponse`; the native completion predicate triggers the existing transport.
- Extend `POST .../sessions/{sessionId}/runs`; preserve the new-prompt body.
- Extract only current decisions, never submit replacement model history as authority.
- One backend approval per round and one decision per request; reject unexpected multiplicity without executing or silently dropping calls. Browser-result batching is unchanged.
- Keep browser-result submission separate; no new action/batch ID or public hook token.
- Pending approval is active work, not a completed run or an editor proposal.
- Preserve initiating-user ownership, original deadline/steps, one credit and Stop fencing.
- No Workflow adoption, SDK upgrade, real mutation or generic plugin framework.

## Verified baseline, not application implementation

Four retained compatibility cases exercise approve/deny with automatic/manual submission
through real SDK 6 `Chat` and `DefaultChatTransport` to the same controlled HTTP route.
IDs/input/decision survive, the response resolves the tool state and streams continued
text. The original application-transport regression now verifies that native
approval without a live runner fence is rejected before network I/O.

Evidence: `packages/ui/src/lib/assistant-approval-compatibility.spec.ts`,
`packages/ui/src/lib/assistant-transport.spec.ts`; 63 UI tests, UI typecheck and lint
passed. Logs: `tmp/ai/approval-auto-submit-{tests,typecheck,lint}.log`.
An initial mock omitted terminal tool output/next-step delimiting and repeatedly
triggered automatic submission; the corrected fixture rejects a third request.
This does not prove authenticated backend integration or WorkflowAgent compatibility.

## Task 1: Extend the existing run contract

**Files — modify:**

- `api/ai/paths/workspaces_{workspaceId}_sessions_{sessionId}_runs.yaml`
- `api/ai/openapi.yaml`, `api/ai/README.md`, `api/ai/tests/contracts.test.mjs`
- `apps/ai/src/ai/chat-request.dto.ts`, `assistant-runs.controller.ts`
- `api/openapi-ts.config.ts` only if needed to preserve SSE generation classification.

**Files — create:** Named schemas under `api/ai/components/schemas/` for
`SubmitAiApprovalResponse` and the mutually exclusive `AiRunRequest`.
Generate clients/models rather than hand-editing them.

**Interface:** Existing new-prompt body OR
`{ runId, taskId, approvalId, approved }`, through the same POST route.
Successful approval continuation returns the existing UI SSE protocol.

- [x] Specify named, closed schemas; one nonblank native approval ID, one boolean decision and the existing 512000-byte request limit. Keep new-prompt clients compatible.
- [x] Reject bodies mixing prompt and decision purposes, extra identity/history/tool-input fields and malformed scope.
- [x] Separate the legacy `POST .../messages` new-prompt alias from the expanded run dispatcher.
- [x] Route approval bodies directly to their owner service, not admission; never append another user prompt or create another run.
- [x] Specify safe errors and duplicate behavior: stable identical `approvalAlreadyApplied` conflict, conflicting `approvalDecisionConflict`, neither resuming twice.
- [x] Run `nx gen api`, `nx lint api` and contract tests. Keep run requests classified as SSE; ordinary CRUD/cancel stay generated JSON operations.

**Verification / exit:** Contract tests demonstrate both request shapes and reject mixed bodies. HTTP tests demonstrate new-prompt compatibility, direct owner dispatch and no admission for approval.

### Task 1 evidence and deliberate boundary

Named `AiRunRequest` branches reference `SendAiSessionMessage` and
`SubmitAiApprovalResponse`; generated Nest models and client types/validators were
regenerated from source. The operation ID and SSE classification remain unchanged.
Runtime parsing rejects mixed bodies, forged context/history/input, invalid UUIDs,
blank/oversized approval IDs, invalid booleans, obsolete approval arrays
and oversized requests. Native IDs are not trimmed or rewritten.

`AssistantApprovalService` was created early only as the owner dispatch boundary.
It currently rejects every valid decision with `409 approvalNotPending`; no pending
approvals are issued. HTTP tests mock its eventual stream to prove dispatch and use
the real fail-closed owner to prove present behavior. Tasks 2–3 must replace that gate
with authorized pending-state consumption and SDK resumption; duplicate outcome codes
are specified now, not implemented prematurely.

Checks passed: `nx gen api`, `nx lint api`, five contract tests,
`nx lint ai --fix`, `nx typecheck ai`, `nx typecheck packages/ui`,
`nx build ai --configuration=production`, and uncached AI tests:
**131 passed, 36 infrastructure-dependent skipped**. These skips are not atomicity
evidence; no storage behavior changed in Task 1. Logs:
`tmp/ai/stage04-task1-{generation,contract-lint,lint,typecheck,ui-typecheck,build,tests}.log`.
No UI production transport change, new endpoint, task-store mutation or Workflow adoption.

### Follow-up: singular decision contract

The decision body is now `{ runId, taskId, approvalId, approved }`; approval arrays
are rejected by strict HTTP parsing. Source schemas, generated models/clients, HTTP
tests and this plan/spec agree. Obsolete generated batch models from this
investigation were moved under `tmp/ai/stage04-obsolete-generated-models/`.
Browser-result batching is unchanged.

A fifth native compatibility case confirms the completion predicate returns false
while a second approval remains unanswered, then true after both decisions. This
does not implement multi-approval application support: Tasks 2–4 must enforce one
pending backend approval per round and fail closed on unexpected multiplicity.

Follow-up checks passed: API generation/lint and five contract tests, AI/UI
typecheck/lint, production AI build, **131 AI tests passed (36 infrastructure skips)**
and **64 UI tests passed**. Logs: `tmp/ai/stage04-single-*.log`. No pending-state,
SDK-resume or UI transport implementation was added by this correction.

## Task 2: Add pending approval to the existing state authority

**Files — create:**

- `apps/ai/src/ai/approval/approval.types.ts`
- `apps/ai/src/ai/approval/approval-policy.ts`

**Files — modify:** `assistant-task.types.ts`, `usage/assistant-task.service.ts`,
`usage/assistant-task.scripts.ts`, `sessions/session-runs.service.ts`,
`database/entities/ai-run.entity.ts`, session DTO/status mappings and
`ai/ai.module.ts` only if needed. Add/register explicit database migrations only for required
status/index changes under `apps/ai/database/migrations/`. Extend the existing
`apps/ai/src/ai/approval/approval.service.ts` fail-closed owner rather than creating
another service.

**Interface:** One pending native approval with exact stored call/input, bounded
preview, owner/run/task, revision and original deadline; atomic decision claim.
Redis is the live authority; PostgreSQL is the run/history projection.

- [x] Define reads as automatic; existing browser handoffs unchanged; sensitive tool enabled only in test composition.
- [x] Add `awaiting-approval` to task/run lifecycle. Audit every active-status check, partial unique index, admission/delete guard, cancellation and expiry reconciliation.
- [x] Store original SDK call input separately from preview formatting; do not change what is approved through normalization.
- [x] Extend existing Lua/state transitions for pending registration and atomic single-decision claim. No parallel approval database engine.
- [x] Validate owner/run/task, exact pending approval ID, revision, deadline and prior decision under the atomic claim; real-store proof recorded below.
- [x] Retain the decision outcome for bounded retry detection; same decision is a stable conflict, opposite decision a distinct conflict, with no second claim.
- [x] Fence terminal/expired/cancelled pending tasks. Primitives do not touch accounting; Task 3 must release waiting-stream concurrency and use a continuation lease, not another reservation.
- [x] Establish real Redis concurrency and PostgreSQL lifecycle/migration evidence before declaring Task 2 complete.

**Verification / exit:** Real Redis concurrent approve/approve and approve/deny tests establish one winning claim. Real PostgreSQL tests establish one active run while awaiting approval, blocked deletion and unchanged terminal outcomes.

### Task 2 implementation and verification boundary

`AssistantTaskService.registerApproval`, `pendingApproval` and `claimApproval` extend
the existing single-key Lua task authority. Registration is revision-fenced and stores
one original call/input separately from its bounded preview; input/transcript JSON stays
opaque to Lua. Claim increments revision, retains exact decision outcomes for the task's
original TTL and never extends deadline or consumes another step. Wrong scope, stale
revision/ID, expired state and cancelled pending work cannot claim. Repeated registration
of a consumed ID is rejected; repeated single-approval rounds preserve earlier outcomes.

The new registered migration updates status/finished constraints and both active-run
indexes. Rollback refuses live approval waits rather than silently terminating them.
Sessions treat approval waits as active for admission, summaries, deletion, cancellation,
checkpoints and expiry. Browser-result continuation still requires `awaiting-client`;
approval consumers explicitly request the new waiting status.

Unit cases cover policy and bounds. Real-store cases passed for concurrent decisions,
scope/revision fencing, Stop races, immutable expiry/steps, preserved input arrays,
lease/debit behavior, active-run conflicts, deletion, cancellation, reconciliation and
migration reversion. The fresh full suite passed **178 tests in 19 files, zero skips**.
Only disposable PostgreSQL `17-alpine` and Redis `7-alpine` containers were used,
bound to loopback ports 18436 and 18479; PostgreSQL data was tmpfs. No existing
volume, full application stack or shared application database was touched.

The first infrastructure run exposed test-state coupling: the new credit test
incremented the shared fixture's monthly usage counter, invalidating older tests.
It now has its own user/workspace accounting namespace and explicit cleanup.
The full suite passed again after asserting exactly one original debit.

Checks passed: `nx gen api`, `nx lint api`, five API contract tests,
`nx lint ai --fix`, `nx typecheck ai`, `nx typecheck packages/ui`,
`nx build ai --configuration=production`, and:

```sh
AI_TEST_POSTGRES_URL=postgres://stage04:stage04-local@127.0.0.1:18436/postgres \
AI_TEST_REDIS_URL=redis://127.0.0.1:18479 \
nx test ai --skip-nx-cache --output-style=static
```

Logs are `tmp/ai/stage04-task2-{generation,lint,typecheck,ui-typecheck,build,tests,infrastructure-tests}.log`.
The earlier no-infrastructure run's skips are not the basis for closing this task;
the final infrastructure log records the fresh 178-test result. Production build
success is not a live image/provider or integrated approval claim.
Both owned proof containers were stopped and removed after verification; the host
Docker daemon was left unchanged. Whitespace and documentation-link checks passed.

The HTTP approval service intentionally remains fail-closed. No pending cards, SDK
resumption, model/tool execution or UI transport change is enabled by this task.
Cross-store persistence/compensation and lease orchestration belong to Task 3.

## Task 3: Connect SDK requests and responses to the state transitions

**Files — modify:** `assistant-runtime.ts`, `assistant-stream.ts`,
`tools/create-tools.ts`, `approval/approval.service.ts`,
`sessions/session-transcript.ts` and shared compensation/accounting paths only as needed.
**Files — create:** Deterministic sensitive-tool fixture under `apps/ai/tests/fixtures/`.

**Interface:** SDK 6 `needsApproval`, native request parts, and server-constructed
`tool-approval-response` messages continuing the existing run.

- [x] Use the real SDK approval protocol; do not create a model-callable permission-request tool.
- [x] Enforce one pending approval per model round before publishing actionable chunks; reject multiple approval requests without executor calls or silently dropping any request.
- [x] Intercept/buffer actionable request chunks until exact pending state and application checkpoint persist. Failure before persistence exposes no actionable card.
- [x] Finish the HTTP segment without marking the run completed; preserve remaining steps and original deadline.
- [x] Authenticate gateway identity, recheck live session write access and initiator before consuming a decision; do not trust echoed tool inputs or client history.
- [x] Reconstruct the SDK response using server-owned transcript and the stored approval ID/call/input.
- [x] Resume with a continuation lease, not a second billing reservation/debit; recheck permissions before the approved executor starts.
- [x] Denial produces zero executor invocations and lets the model continue; expiry/Stop/stale/conflicting decisions cannot revive work.
- [x] On failure after decision claim, fence/terminate and log compensation; never retry uncertain sensitive work as if exactly-once execution were guaranteed.
- [x] Persist sanitized attribution/native approval history without tokens, live hooks or executable reload state.

**Verification / exit:** Fixture counter stays zero before approval and after denial; approval continues once. Fault injection covers pending persistence, projection failure, post-claim failure, lease failure and provider failure without extra credits or unsafe retries.

### Task 3 implementation and evidence

`assistant-stream.ts` buffers sensitive input/approval chunks and publishes them only
after Redis registration and the PostgreSQL waiting checkpoint succeed. Multiple
approvals or a mixed browser/approval handoff fail closed. Waiting ends the HTTP
segment, releases concurrency and preserves the same task/run, deadline and steps.
The native continuation resolves the original assistant tool part rather than
creating an unrelated result message.

`AssistantApprovalService` validates live write access and initiating-user scope,
checks pending/consumed outcomes, reconstructs the native decision from server
messages, claims atomically, checkpoints and obtains a continuation lease.
`guardApprovalTools` rechecks exact input, live access and Redis running/revision/
approved-call fencing before execution. Failed registration/projection exposes no
actionable card; post-claim failures terminate and log compensation instead of
retrying uncertain work. Sanitized approval parts remain display-only in history.

The sensitive tool exists only in `tests/fixtures/sensitive-tool.ts`, injected by
test composition. Production tool composition and UI behavior remain unchanged.
No SDK upgrade, Workflow integration or new product mutation was added.

`tests/approval.spec.ts` covers approval/denial, successive rounds, fixed deadline/
cumulative steps, unexpected multiplicity, Redis/projection/lease/provider failures,
revoked access, wrong initiator, Stop-before-execution and sanitized history.
Two integration cases use real Redis and PostgreSQL with fresh service instances:
both decisions finish the same run, one original credit is recorded, denial executes
nothing, approval executes once, and identical/opposite retries return their stable
conflicts without another provider/executor start. Existing real-store tests cover
expiry, claim concurrency and terminal cancellation fencing.

The fresh full suite passed **193 tests in 20 files, zero skips** using isolated
PostgreSQL `17-alpine` and Redis `7-alpine`, loopback ports 18436/18479 and tmpfs
PostgreSQL storage. No existing volumes or full stack were used.
Logs: `tmp/ai/stage04-task3-{tests,infrastructure-tests,lint,typecheck,generation,api-lint,build,ui-typecheck}.log`.
The provider is deterministic `MockLanguageModelV3`; this does not establish live
external-provider cancellation, browser approval lifecycle or Stage 01 deployment.
API generation/lint and five contract cases, AI/UI typecheck, AI lint, production
AI build, whitespace and documentation-link checks passed. Both owned containers
were stopped and removed after verification; the host Docker daemon was left intact.

### Authorized readability follow-up

After reviewing Task 3, the user separately authorized separating the shared stream's
responsibilities. Admission, browser-result and approval owners retain their explicit
preparation paths. Approval preparation now returns both server messages and the exact
current assistant message to continue; the stream no longer infers approval purpose
from stored decision flags or scans older responses for a pending tool call.

`stream/transcript.ts` owns snapshots/checkpoint recording, `stream/approval-request.ts`
owns withheld approval chunks, and `stream/browser-handoff.ts` owns authorized editor
handoffs. `streamAssistantTask` retains the single SDK loop, segment outcome, abort,
deadline and lease cleanup. Incoming purpose does not restrict outgoing handoff type.
`cancellationBinding` was renamed `controlBinding` because both cancellation and
approval use its scope/initiator validation, including terminal retries.

Fresh verification passed **194 tests in 20 files with real Redis/PostgreSQL, zero
skips**, plus AI lint/typecheck and production build. Added assertions cover current
response selection, unmodified source history, duplicate call rejection and mismatched
input rejection. Logs: `tmp/ai/stream-refactor-{tests,infrastructure-tests,lint,typecheck,build}.log`.
No route, UI, credit/deadline policy or product-tool change; Task 4 remains unstarted.

## Task 4: Integrate native automatic submission with the runner

**Files — modify:**

- `packages/ui/src/lib/assistant/transport.ts`
- `packages/ui/src/lib/assistant/runner.ts`
- `packages/ui/src/lib/assistant/protocol.ts`
- `packages/ui/src/hooks/use-assistant-chat.ts`
- Existing transport, runner and approval compatibility specs.

**Files — create:** `packages/ui/src/lib/assistant/approvals/approval-response.ts`
for extracting/validating native live decision parts, and `approval-continuation.ts`
for one automatic segment's completion/fencing; no second transport.

**Interface:** Native `addToolApprovalResponse` invokes automatic submission through
the existing transport. Runner retains the active run across approval waits and owns
the resulting request/stream's cancellation and completion.

- [x] Add transport approval extraction before the user-prompt branch; accept exactly one fresh decision matching the current server-issued task/run and pending approval. Reject multiple pending/decided approvals instead of taking the first.
- [x] Send the Task 1 decision envelope to the existing `/runs` URL; preserve existing new-prompt and browser `/client-results` paths.
- [x] Use `lastAssistantMessageIsCompleteWithApprovalResponses` with a live runner fence; do not globally auto-submit browser tool outputs.
- [x] Introduce explicit waiting/deciding lifecycle while retaining the same task binding, deadline and AbortController ownership.
- [x] Refactor terminal cleanup so the first approval segment's finish does not clear the live task, mark proposals ready, or permit another prompt.
- [x] Track automatic request completion/errors in the same coordinator; settle once, including another approval round or later browser handoff.
- [x] Stop/dispose/timeout fences pending decisions and aborts active approval continuation, including races during request preparation.
- [x] Require the resumed stream to resolve the approval tool state; reject repeated automatic submissions rather than looping on old parts.

**Verification / exit:** Real Chat plus controlled HTTP tests exercise approve/deny, rejection of unexpected multiple pending approvals, repeat single-approval rounds, mixed browser handoff, Stop-before-send and Stop-in-stream. Verify the native completion predicate waits for all approval parts, so this stage must enforce its single-pending invariant before cards are exposed. Native API causes the request—no custom card fetch. Saved history cannot submit a decision.

### Task 4 evidence — 2026-12-16

`assistant-approval-runner.spec.ts` exercises real SDK Chat plus the application
transport/runner: exact singular envelope on the same route, approve/deny, successive
rounds, browser handoff before/after approval, rejected HTTP continuation, changed
input/decision, multiplicity, foreign session, reused saved response, missing terminal
tool output, consumed replay, Stop/dispose/expiry and Stop while auth/request preparation
or the automatic stream is pending. The runner retains `busy` and its original
deadline/binding; review is delayed until the entire run settles. Native callbacks
cause the request, not an approval-specific fetch.

- `nx test packages/ui --skip-nx-cache --output-style=static`: 85 tests, 11 files, zero skips.
- `nx typecheck packages/ui`, `nx typecheck web`, `nx lint packages/ui --fix`: pass.
- `nx build web`: pass; existing build warnings are unchanged.
- `node packages/ui/tests/browser/run.mjs`: final run passes the real BlockNote/Yjs
  fixture and new `assistant-approval-lifecycle.tsx`. The latter mounts the actual
  hook under StrictMode from unsaved entry, creates one session, uses native
  approve/deny, and checks the exact automatic envelope with no editor review.
  Existing Accept/Discard, collaborator edits, Stop and zero history-hydration writes
  remain covered. The first browser attempt hit an optimizer-invalidated dynamic
  import during concurrent compilation; retry after compilation passed, with no
  product/config workaround.
- Logs: `tmp/ai/stage04-task4-{tests,typecheck,web-typecheck,lint,build-web,browser,browser-retry,browser-final}.log`.
- Whitespace and relative Markdown links pass for all 17 changed files.
  Owned Vite/Firefox process groups were stopped after the final browser proof.

Backend/state code and contracts are unchanged; reuse the Task 3/refactor real-store
evidence for those unchanged boundaries rather than claim a fresh infrastructure run.
Controlled HTTP/browser fixtures do not prove live authenticated provider/editor
collaboration or separate Commit. Task 5 cards and Task 6 release/security closure
remain unstarted; Stage 01 remains no-go.

A final race test exposed that stalled auth preparation could keep the SDK request
pending after Stop and delay a subsequent run. The same transport now races request
preparation against its SDK AbortSignal, removes the listener on settlement and keeps
the pre-fetch abort guard. Late auth completion cannot fetch or deliver an old error
into a newer approval coordinator. The regression stops a gated automatic request,
starts another run before releasing the old gate, then completes the new decision.

## Task 5: Render approval without changing editor review

**Files — create:** `packages/ui/src/components/assistant-approval.tsx` and a small
`packages/ui/src/lib/assistant/approvals/approval-presenter.ts` for bounded preview
mapping. Add action-specific presenters only when a real tool is separately selected.
**Files — modify:** `assistant-view.tsx`, `assistant-history.ts` and relevant UI/browser tests.

**Interface:** SDK-native approval state plus authorized server preview;
Approve/Deny callbacks call `chat.addToolApprovalResponse({ id, approved })`.

- [x] Show exact target/effect and remaining validity, not raw arbitrary model markup.
- [x] Disable controls while deciding and after consumption, denial, cancellation or expiry.
- [x] Display historical approval/attribution without live controls or automatic resubmission after hydration.
- [x] Keep backend execution out of the presenter; no mutation request or direct Workflow hook.
- [x] Keep Approve/Deny distinct from Accept/Discard and Commit in labels, state and event handlers.
- [x] Verify keyboard access, meaningful button labels and visible pending/error states using existing UI primitives.

**Verification / exit:** Card tests establish correct native callback/disabled states; real editor/browser fixture establishes approval does not accept, discard or commit proposals and preserves collaborator-safe review.

### Task 5 evidence — 2026-12-16

`approval-presenter.ts` maps bounded server previews and exact native JSON arguments
to plain text. Missing or oversized arguments disable approval rather than silently
truncating actionable details. No product mutation has been chosen: these are generic
test-tool previews, not a claim of action-specific semantic mutation previews.
`AssistantApproval` uses existing Card/Button primitives, fixed-deadline checks and
single-click fencing; its only callback is `chat.addToolApprovalResponse`.
The view requires matching live message and native approval IDs. Historical cards
remain display-only even when the viewer gains write permission.

- `nx test packages/ui --skip-nx-cache --output-style=static`: **91 passed**, zero skips.
- `nx typecheck packages/ui`, `nx typecheck web`, `nx lint packages/ui --fix`
  and `nx build web`: passed (existing lint warnings remain).
- `node packages/ui/tests/browser/run.mjs`: passed with actual `AssistantView`
  approve/deny, pending/error/expiry states, double clicks, read-only attribution,
  escaped markup and history hydration. The real BlockNote/Yjs fixture keeps a
  proposal pending while both decisions run; neither editor nor collaborator
  document changes. Separate Discard still removes only the proposal and preserves
  collaborator edits. No Commit request is made.
- Temporary `tmp/ai/approval-keyboard.{html,tsx,mjs}` drives real Firefox keyboard
  input: Tab order, details expansion, Deny with Enter, Approve with Space and
  tabbing out without a focus trap all passed. The driver closes its own tab.

Logs: `tmp/ai/stage04-task5-{tests,typecheck,web-typecheck,lint,build-web,browser-final,keyboard}.log`.
Browser checks use controlled HTTP and deterministic test tools, not live identity,
provider, collaborative server or a real Commit. Backend runtime/store code is
unchanged; the prior 194-test real-store evidence remains applicable, not a fresh
Task 5 infrastructure run. Task 6 still owns final security/regression closure.
Test runner cleanup now closes its own browser context to avoid stale fixture tabs;
cold optimizer/stale-tab failures during development were resolved before the final
passing run without product or Vite configuration changes.

## Task 6: Close the security/regression evidence and extension docs

**Files — create/extend:** `apps/ai/tests/approval.spec.ts`, real-store approval cases,
`service-boundaries.spec.ts`, `session-generation.spec.ts`, UI approval/runner/transport
specs and `packages/ui/tests/browser/`. Update `apps/ai/AGENTS.md`,
`HOW_TO_ADD_TOOLS.md`, `packages/ui/AGENTS.md`, API README and this plan/spec.

- [x] Audit rejection of another user, cross-workspace/session/run/task/approval IDs, revoked access, missing pending state, modified payload, unexpected multiple approvals and expired decisions.
- [x] Establish the strengthened real-store single-consumption/executor-fence cases, stable identical retry and approve-versus-deny conflict; count actual model/executor starts.
- [x] Audit active-run blocking, Stop/expiry, fixed budget and single credit against storage, SDK and runner evidence, including the final fresh real-store run.
- [x] Distinguish retry-safe decision consumption from at-least-once/uncertain tool execution; no product mutation claim without Stage 06.
- [x] Run API generation/contract lint/tests; AI/UI tests and typecheck/lint; affected production builds. Reuse unchanged Task 5 real-editor browser evidence explicitly.
- [x] Provide disposable Redis/Postgres test endpoints for atomicity evidence. The final run passes with zero skips.
- [x] Record commands, versions, evidence paths, failures and final status. Document native registration and Stage 05 replacement mapping.

### Task 6 audit and verification record — 2026-12-16

The audit changes tests and guidance only. No production implementation, dependency,
contract shape or public endpoint changes. `HOW_TO_ADD_TOOLS.md` now documents literal
native approval registration, explicit composition/risk review, one pending call,
safe preview requirements, server-owned decision reconstruction and the Stage 05
replacement boundary. In particular, unknown unmarked tool names classify as automatic;
there is no automatic mutation-risk detector. No production mutation is registered.

| Claim                                           | Evidence and disposition                                                                                                                                                                                                                                  |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authenticated, closed decision envelope         | `service-boundaries.spec.ts` exercises gateway identity, 401, forged/mixed input rejection and the existing route. `approval.spec.ts` covers initiator/access rejection before claim and access recheck before execution.                                 |
| Exact server-owned native call                  | `approval.spec.ts` rejects mutated input, native approval ID, call ID, tool name, duplicate calls and older assistant responses; fresh non-store cases pass. No client input/history is accepted.                                                         |
| Single consumption and stable retry             | Fresh real-store tests cover concurrent identical/opposite Lua claims, concurrent full-service submissions across instances, approve/deny executor counts and stable consumed retry codes. Exactly one full-service submission wins.                      |
| Executor-time fencing                           | Fresh direct real Redis tests require exact owner/session/run/revision/approval/call and an approved live claim, rejecting denial and Stop. SDK Stop tests prevent execution after cancellation.                                                          |
| Active wait, budget and accounting              | Existing PostgreSQL tests cover active-run uniqueness, delete/admit blocking, initiator and expiry. Existing Redis/SDK tests cover cumulative steps, fixed TTL/deadline and one debit; client tests cover Stop during waiting, preparation and streaming. |
| Independent editor review and historical safety | Reuse Task 5 actual-view and real BlockNote/Yjs browser evidence, native keyboard checks and historical read-only controls. Editor, runner, cards and browser fixture are unchanged in Task 6. Fresh UI tests pass.                                       |
| No uncertain replay                             | SDK post-claim persistence/lease/provider faults and executor counts pass. Consuming one decision is not exactly-once I/O, rollback or permission to retry a mutation. Owning-service transactional idempotency remains Stage 06.                         |

Fresh commands/results:

- `nx gen api`, `nx lint api`: passed; regeneration leaves no tracked generated diff.
- `node --test api/ai/tests/contracts.test.mjs apps/web/tests/assistant-route.test.mjs`:
  **8 passed**, zero skips.
- `nx test ai --skip-nx-cache --output-style=static`: **147 passed, 49 skipped**.
  This initial no-infrastructure run is superseded for storage claims by the final
  **196 passed, zero skips** real PostgreSQL/Redis run below.
- `nx test packages/ui --skip-nx-cache --output-style=static`: **91 passed**, zero skips.
- `nx run-many -t typecheck -p ai,packages/ui,web`, lint for all three projects,
  `nx build ai --configuration=production` and `nx build web`: passed.

Logs: `tmp/ai/stage04-task6-{generation,api-lint,contract-tests,ai-tests,ui-tests,typecheck,ai-lint,ui-lint,web-lint,build-ai,build-web}.log`.
Installed versions: Node 26.13.1, pnpm 12.14.0, SDK `ai` 6.0.347,
`@ai-sdk/react` 3.0.350, compatible provider 2.0.96 and BlockNote 0.55.0.

The prior `tmp/ai/stream-refactor-infrastructure-tests.log` records **194 tests,
zero skips** against real disposable PostgreSQL/Redis. Its unchanged application/store
implementation and existing cases remain useful scoped evidence. The final fresh
196-test run additionally covers the new executor-fence and concurrent full-service cases.
Task 5 browser evidence is `tmp/ai/stage04-task5-browser-final.log` and
`tmp/ai/stage04-task5-keyboard.log`; neither is authenticated live-stack/provider,
collaborative-server or real Commit proof.

**Resolved infrastructure blocker:** Docker was initially unavailable and the user
chose to continue without it. The user subsequently started Docker and authorized
the remaining tests. Docker 29.10.2 was available; only owned `--rm` containers
`notopia-ai-stage04-final-postgres` (PostgreSQL 17 Alpine, tmpfs data) and
`notopia-ai-stage04-final-redis` (Redis 7 Alpine) were created on loopback ports.
The already-running development stack and its volumes were not used or modified.

```sh
AI_TEST_POSTGRES_URL=postgres://stage04:stage04-local@127.0.0.1:18436/postgres \
AI_TEST_REDIS_URL=redis://127.0.0.1:18479 \
nx test ai --skip-nx-cache --output-style=static
```

**Result:** 196 tests in 20 files passed, zero skips. Both approval/denial cases
reject forged scope without consuming the valid wait, race two full-service
submissions, assert one winner and one loser, verify one original credit and
check provider/executor counts and stable retry outcomes. Direct Redis execution
fences also pass. Log: `tmp/ai/stage04-task6-infrastructure-tests.log`.
Both owned containers were stopped and automatically removed after verification.
Docker and all pre-existing stack containers were left running.

**Closure:** Stage 04 passes within this implementation/test scope. Native shared
Chat, automatic submission, real-store atomicity and deterministic real-editor
evidence do not establish live authenticated provider/collaboration/Commit behavior,
retry-safe product mutations, actual production-image compatibility or Workflow
adoption. Those remain separately gated; Stage 01 remains no-go. Stage 05 and
production deployment are not authorized by closing Stage 04.

## Verification budget and exit

| Claim                                         | Owner                | Minimum decisive evidence                                                      |
| --------------------------------------------- | -------------------- | ------------------------------------------------------------------------------ |
| Native client response reaches existing route | Stage 04 implementer | Real Chat/HTTP transport approval and denial, no new URL                       |
| Decision is initiator-only and one-shot       | Stage 04 implementer | HTTP scope tests plus real Redis concurrency and PostgreSQL active-run checks  |
| Approval wait preserves lifecycle/accounting  | Stage 04 implementer | Runner Stop/expiry races plus lease/debit counters across backend continuation |
| No denied/uncertain replayed side effect      | Stage 04 implementer | Executor counters and persistence/post-claim fault injection                   |
| Editor review stays independent               | Stage 04 implementer | Focused real BlockNote/Yjs browser fixture plus history hydration checks       |

Reuse unchanged evidence only with explicit scope. Do not count the SDK-only baseline
as integrated application proof, or the browser fixture as authenticated live-stack proof.
Exit requires all decisive claims, no dedicated approval endpoint, no new product mutation,
and a recorded review of remaining deployment limitations. Stage 05 is not started here.
