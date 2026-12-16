# AI Tool Runtime 02 — API and Service Boundaries Implementation Plan

**Goal:** Separate APIs and actual service ownership without changing product behavior.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-02-boundaries-design.md).
**Depends on:** Stage 01 compatibility decision.
**Architecture:** Thin controllers, responsibility-specific services, existing session/accounting owners and a replaceable assistant runtime.

**Status:** Tasks 1–4 separately authorized and completed; Stage 02 closed on 2026-12-15.
Stage 01 remains production no-go. The new routes are mounted with the existing
runtime; in-repository callers are migrated and Workflow adoption is not authorized.

### Task 1: Contract-first routes

**Files:**

- Modify: `api/ai/openapi.yaml`, `api/ai/README.md`, existing `api/ai/components/schemas/{AiRun,AiContinuation,AiCancellation,SendAiSessionMessage}.yaml` as needed.
- Create: `api/ai/paths/editor_generations.yaml`, `workspaces_{workspaceId}_sessions_{sessionId}_runs.yaml`, `workspaces_{workspaceId}_sessions_{sessionId}_runs_{runId}_client-results.yaml`, `workspaces_{workspaceId}_sessions_{sessionId}_runs_{runId}_cancel.yaml`.
- Create reusable `runId` and workspace-hint parameters and request schemas under `api/ai/components/`.
- Generate: `packages/api-ai-nestjs-server/`, `packages/api-gen/`, `api/bundled/`; inspect `api/openapi-ts.config.ts` streaming classification.

**Interfaces:** Editor stream; admitted session run stream; exact pending action result; idempotent terminal cancellation response. JSON and stream errors retain safe code/message shapes.

- [x] Fix operation IDs, schemas, size limits, required bindings and status/error contracts before handlers.
- [x] Preserve paired ownership checks and exact-output validation in the contracts; do not accept arbitrary message arrays on run/result endpoints. Runtime enforcement is Tasks 2/4.
- [x] Keep SSE operations classified separately from generated CRUD hooks.
- [x] Run `nx gen api` and `nx lint api`; inspect generated client/controller diff, never edit generated files by hand.
- [x] Update stale README statements against implemented behavior, not old planning status.

**Contract decisions:** `POST .../runs/{runId}/client-results` submits the complete
pending browser-action batch. The existing one-shot token binds the current
continuation; `toolCallId` matches each expected output. No extra public action or
batch ID is needed. Submit all exact outputs once; do not accumulate partial
results. Keep the temporary task/token proof and fixed deadline/step budget
without another debit. Stage 05 must preserve equivalent stale/replay protection
when replacing the legacy runtime, not assume a run ID alone authorizes resume.
Run cancellation returns 204 for a matching authorized terminal run without
rewriting its outcome; ownership and task checks still apply. Legacy routes stay
unchanged until caller migration.

**Evidence:** `nx gen api`, `nx lint api`, `nx typecheck ai`, and
`node --test api/ai/tests/contracts.test.mjs`. Four focused contract tests cover
closed/authenticated schemas, retained legacy operations, generated SSE exclusions,
JSON cancellation mutation, and request/output shapes. Named result schemas avoid
broken anonymous-union imports in the installed Nest generator. True-only
readiness uses `type: boolean` plus `not: { const: false }` because direct boolean
enum/const generates invalid TypeScript; generated Zod omits `not`, which is
explicitly tested/documented and must be enforced by handlers. No runtime safety
claim is established by generated DTOs or these contract tests.

### Task 2: Extract service owners

**Files:**

- Create under `apps/ai/src/ai/`: `editor-generation.controller.ts`, `editor-generation.service.ts`, `assistant-runs.controller.ts`, `assistant-admission.service.ts`, `assistant-results.service.ts`, `assistant-cancellation.service.ts`, `assistant-runtime.ts`.
- Create `request-context.ts` and `stream-response.ts` only for real shared logic.
- Modify: `ai.service.ts`, `ai.controller.ts`, `ai.module.ts`, `chat-request.dto.ts`, `assistant-stream.ts`.
- Reuse: `sessions/session-runs.service.ts`, `sessions/sessions.service.ts`, `usage/usage.service.ts`, `usage/assistant-task.service.ts`.

**Interfaces:** Trusted request context; admitted run with owner/deadline/budget; runtime start/resume/cancel. Exact method types follow stage 01 and generated schemas, not speculative SDK names.

- [x] Move editor-only preparation/stream logic out of `AiService`.
- [x] Move assistant admission, history loading and reservation sequencing into admission ownership; preserve compensation on failed startup.
- [x] Move result validation/resume and cancellation into their respective services.
- [x] Place old task orchestration behind one explicit runtime adapter for replacement in stage 05.
- [x] Keep controllers limited to validation, identity extraction, stream/response wiring and calls to the responsible owner.
- [x] Remove empty wrappers and dead branches; do not keep `AiService` as a giant dispatcher behind renamed controllers.

**Implemented:** New editor/run controllers call their responsible services directly.
`AiService` is only a small legacy `POST /ai` dispatcher; the old saved-message
endpoint calls admission directly. `AssistantRuntime` owns shared model execution,
ordered checkpoints, handoff and compensation; existing task, usage and session
services retain their storage/accounting responsibilities. No Workflow or SDK change.

Strict runtime parsers enforce endpoint-specific fields, body/output bounds,
true-only editor readiness, unique nonblank tool-call IDs and trusted path binding.
Run-bound cancellation preserves terminal outcomes, but requires current permission,
initiator identity and a matching still-valid task proof; missing/expired proof is 409. Scoped run lookup now distinguishes missing run (404), other initiator (403)
and stale state (409), including the legacy continuation adapter.

**Task 2 evidence:** `nx gen api`, `nx lint api`, `nx lint ai --fix`,
`nx typecheck ai`, `nx build ai --configuration=production`, and four contract tests
passed. `nx test ai --skip-nx-cache` with disposable PostgreSQL/Redis passed
**153 tests across 17 files, zero skipped**. New HTTP tests exercise guards, owner
dispatch, SSE/204 responses and rejected cross-purpose inputs; real persistence
tests cover terminal cancellation scope, repeated cancellation and unchanged debit.
Logs: `tmp/ai/stage02-task2-*.log`. Temporary fixtures are stopped after verification.
This is not a production-image or live-provider proof; UI transport and navigation
checks remain for Tasks 3–4.

**Readability correction:** The user identified editor DTO coupling and indirect
`streamSessionRequest → stream → execute(prepare callback)` control flow.
Controller and admission now expose `createRun`; results expose `resumeRun`.
Assistant-specific inputs exclude editor-mode flags; legacy conversion stays in
`AiService`. Admission explicitly prepares a conversation/task, results explicitly
claims and validates the continuation, and runtime `stream` consumes prepared work.
`createFromConversation` names the shared admission path for server-loaded history
and legacy sessionless input. No runtime preparation callback remains. The follow-up
real PostgreSQL/Redis run, lint, typecheck and production build are recorded under
`tmp/ai/stage02-readability-*.log`; UI migration remains pending.

### Task 3: Migrate callers and preserve unsaved entry

**Files:** Modify `packages/ui/src/lib/assistant-transport.ts`, `packages/ui/src/hooks/use-assistant-chat.ts`, `use-assistant-sessions.ts`, `packages/ui/src/contexts/ai-context.tsx` if needed, and AI callers under `apps/web/src/` located during implementation.

**Interfaces:** Generated JSON API for session/cancel/result operations where applicable; specialized typed AI stream transport; no arbitrary fetch replacement for ordinary generated operations.

- [x] Route BlockNote editor generation separately from assistant runs.
- [x] Ensure unsaved assistant UI creates a legitimate session before admission, using one stable entry transition rather than duplicate StrictMode/session creation.
- [x] Route continuation/results and cancellation by run ID, existing one-shot token and exact tool-call IDs with original ownership; do not introduce an extra action/batch ID.
- [x] Preserve error normalization and review behavior while changing URLs.
- [x] If a legacy adapter is needed, document its callers and stage 05 removal; do not add public placeholder approval/status/event handlers.

**Task 3 implementation:** Editor transport uses `/ai/editor/generations`.
Assistant transport submits only the new prompt to session `/runs`, posts complete
pending outputs to run `/client-results`, and uses generated JSON helpers for
session creation and cancellation. Generated request types constrain the stream
bodies too. Unsaved entry shares a lazy session-creation promise, reuses its result,
and prevents a stopped request from admitting a run after creation completes.
Fresh server task events bind Stop to the actual session/run. No mount-time I/O,
extra action ID, history replacement or review/executor change was introduced.

Legacy `POST /ai` and POST session messages remain external compatibility/test
adapters, not current UI transport targets. Stage 05 removal requires a consumer
audit; GET messages remains history. Web navigation still uses the existing
session shell; standalone unsaved entry's created session is discoverable in history.

**Task 3 evidence:** UI tests (52 across nine files), UI/web typecheck and lint,
web build, three web route tests and both deterministic browser fixtures pass.
The real-editor fixture retains concurrent Yjs edits and zero history-hydration
writes; the new StrictMode fixture proves zero mount-time creations, one session
for two prompts and two correctly bound cancellations. Transport tests additionally
cover creation failure/retry, concurrent creation and Stop during creation.
Logs: `tmp/ai/stage02-task3-*.log`. These are controlled-transport browser proofs,
not live authentication, collaborative-provider or separate Commit evidence.
Task 4's final cross-boundary evidence is recorded below.

### Task 4: Verify service and transport boundaries

**Files:** Modify `apps/ai/tests/{request,stream,session-generation,assistant-admission,assistant-results,access}.spec.ts`, UI transport/runner tests and `apps/web/tests/assistant-route.test.mjs`.

- [x] Verify editor requests cannot enter assistant continuation paths, and assistant results cannot replace history.
- [x] Verify cross-workspace/run/initiator mismatches fail before work or credit consumption.
- [x] Verify duplicate admission and failed Redis reservation retain existing debit/compensation semantics.
- [x] Verify reader, writer and delete-only cases and unsaved-to-saved entry navigation.
- [x] Run affected tests plus `nx typecheck ai`, `nx lint ai --fix`, UI/web typecheck and lint; run generation checks after contract changes.

**Task 4 evidence — 2026-12-15:** No production implementation or API contract
changed in this task. Added five service-level failure cases and expanded the web
browser fixture; corrected stale caller descriptions in `apps/ai/AGENTS.md`.

| Claim                                                               | Evidence and limits                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoints cannot cross responsibilities or replace history          | Existing real HTTP boundary tests reject editor continuation flags and result history/scope injection before owner invocation. Contract tests and UI transports enforce distinct envelopes.                                                                                                                                                                                                   |
| Scope/initiator failures do not start model work or claim capacity  | New service tests reject conflicting workspace hints and failed run/initiator resolution before task claim, lease, reservation or checkpoint. Existing persistence/task tests establish actual scoped lookup, owner binding and one-shot token behavior.                                                                                                                                      |
| Reservation failure does not create successful work or double debit | New failure injection covers reservation rejection and task creation failure after reservation: admitted run fails, provider/start remain untouched, and confirmed pre-start reservation releases with refund. Existing real Redis quota/dedup tests and PostgreSQL concurrent admission tests cover atomic storage semantics. An uncertain failed reservation is not automatically refunded. |
| Capabilities remain independent                                     | Session HTTP tests cover read/write/delete independently; the existing real browser fixture checks delete without write, writer controls, remote active runs and lost access. Delete capability does not grant cancellation takeover.                                                                                                                                                         |
| Unsaved entry retains a stable saved destination                    | Task 3 StrictMode/transport tests cover lazy shared creation and Stop during creation. Expanded web browser test creates one conversation from discovery, selects its saved URL, then Back/Forward restores it without repeated creation or generation.                                                                                                                                       |
| Owners are real boundaries                                          | Source review confirms editor/run/result/cancel controllers call their responsible service, not `AiService`; only legacy `POST /ai` uses that small dispatcher. Legacy session-message POST directly delegates to admission.                                                                                                                                                                  |

Fresh checks passed: AI **122 tests**, UI **52 tests**, seven combined API-contract/
web-route tests, AI/UI/web typechecks, AI/UI/web lint, the expanded web browser
fixture, and `git diff --check`. Logs: `tmp/ai/stage02-task4-*.log`.
Browser fixtures initially collided over the shared Vite optimizer; running the web
fixture alone after forced optimization passed without a product-code change.

The fresh AI run skipped **36** infrastructure cases: Docker was stopped, and
noninteractive sudo could not restart it. These skips are **not** passes.
Reuse the earlier **153-test, zero-skip** PostgreSQL/Redis run in
`tmp/ai/stage02-readability-infrastructure-tests.log`: production service/storage
implementation, dependencies and those infrastructure cases are unchanged.
The five new failure-injection cases passed in the fresh run. Task 3's real
BlockNote/Yjs browser evidence is also reused because editor/runner code is
unchanged. No claim is made about live authentication, provider cancellation,
collaborative-provider synchronization or separate Commit.

## Verification budget / exit

Stage 02 implementer owns route parity and service separation. Minimum evidence: targeted HTTP/transport tests and a source review proving controller → responsible service, not controller → old dispatcher. Reuse existing billing and persistence suites unless their owners change. Exit only when current callers have a documented migration path and no product entry point is lost.

**Exit:** Stage 02's independently authorized boundary refactor is complete with
the existing SDK 6/Redis runtime. Current callers use the split API; legacy adapter
removal remains assigned to Stage 05 after consumer audit. Stage 01's production
no-go is unchanged, and completing this stage does not authorize Stage 03 or a
Workflow cutover.
