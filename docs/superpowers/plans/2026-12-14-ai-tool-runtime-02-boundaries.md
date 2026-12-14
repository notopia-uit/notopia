# AI Tool Runtime 02 — API and Service Boundaries Implementation Plan

**Goal:** Separate APIs and actual service ownership without changing product behavior.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-02-boundaries-design.md).
**Depends on:** Stage 01 compatibility decision.
**Architecture:** Thin controllers, responsibility-specific services, existing session/accounting owners and a replaceable assistant runtime.

### Task 1: Contract-first routes

**Files:**

- Modify: `api/ai/openapi.yaml`, `api/ai/README.md`, existing `api/ai/components/schemas/{AiRun,AiContinuation,AiCancellation,SendAiSessionMessage}.yaml` as needed.
- Create: `api/ai/paths/editor_generations.yaml`, `workspaces_{workspaceId}_sessions_{sessionId}_runs.yaml`, `workspaces_{workspaceId}_sessions_{sessionId}_runs_{runId}_client-actions_{actionId}_result.yaml`, `workspaces_{workspaceId}_sessions_{sessionId}_runs_{runId}_cancel.yaml`.
- Create reusable `runId`/`actionId` parameters and request schemas under `api/ai/components/`.
- Generate: `packages/api-ai-nestjs-server/`, `packages/api-gen/`, `api/bundled/`; inspect `api/openapi-ts.config.ts` streaming classification.

**Interfaces:** Editor stream; admitted session run stream; exact pending action result; idempotent terminal cancellation response. JSON and stream errors retain safe code/message shapes.

- [ ] Fix operation IDs, schemas, size limits, required bindings and status/error contracts before handlers.
- [ ] Preserve paired ownership checks and exact-output validation; do not accept arbitrary message arrays on run/result endpoints.
- [ ] Keep SSE operations classified separately from generated CRUD hooks.
- [ ] Run `nx gen api` and `nx lint api`; inspect generated client/controller diff, never edit generated files by hand.
- [ ] Update stale README statements against implemented behavior, not old planning status.

### Task 2: Extract service owners

**Files:**

- Create under `apps/ai/src/ai/`: `editor-generation.controller.ts`, `editor-generation.service.ts`, `assistant-runs.controller.ts`, `assistant-admission.service.ts`, `assistant-results.service.ts`, `assistant-cancellation.service.ts`, `assistant-runtime.ts`.
- Create `request-context.ts` and `stream-response.ts` only for real shared logic.
- Modify: `ai.service.ts`, `ai.controller.ts`, `ai.module.ts`, `chat-request.dto.ts`, `assistant-stream.ts`.
- Reuse: `sessions/session-runs.service.ts`, `sessions/sessions.service.ts`, `usage/usage.service.ts`, `usage/assistant-task.service.ts`.

**Interfaces:** Trusted request context; admitted run with owner/deadline/budget; runtime start/resume/cancel. Exact method types follow stage 01 and generated schemas, not speculative SDK names.

- [ ] Move editor-only preparation/stream logic out of `AiService`.
- [ ] Move assistant admission, history loading and reservation sequencing into admission ownership; preserve compensation on failed startup.
- [ ] Move result validation/resume and cancellation into their respective services.
- [ ] Place old task orchestration behind one explicit runtime adapter for replacement in stage 05.
- [ ] Keep controllers limited to validation, identity extraction, stream/response wiring and calls to the responsible owner.
- [ ] Remove empty wrappers and dead branches; do not keep `AiService` as a giant dispatcher behind renamed controllers.

### Task 3: Migrate callers and preserve unsaved entry

**Files:** Modify `packages/ui/src/lib/assistant-transport.ts`, `packages/ui/src/hooks/use-assistant-chat.ts`, `use-assistant-sessions.ts`, `packages/ui/src/contexts/ai-context.tsx` if needed, and AI callers under `apps/web/src/` located during implementation.

**Interfaces:** Generated JSON API for session/cancel/result operations where applicable; specialized typed AI stream transport; no arbitrary fetch replacement for ordinary generated operations.

- [ ] Route BlockNote editor generation separately from assistant runs.
- [ ] Ensure unsaved assistant UI creates a legitimate session before admission, using one stable entry transition rather than duplicate StrictMode/session creation.
- [ ] Route continuation/results and cancellation by run/action IDs with original ownership.
- [ ] Preserve error normalization and review behavior while changing URLs.
- [ ] If a legacy adapter is needed, document its callers and stage 05 removal; do not add public placeholder approval/status/event handlers.

### Task 4: Verify service and transport boundaries

**Files:** Modify `apps/ai/tests/{request,stream,session-generation,assistant-admission,assistant-results,access}.spec.ts`, UI transport/runner tests and `apps/web/tests/assistant-route.test.mjs`.

- [ ] Verify editor requests cannot enter assistant continuation paths, and assistant results cannot replace history.
- [ ] Verify cross-workspace/run/initiator mismatches fail before work or credit consumption.
- [ ] Verify duplicate admission and failed Redis reservation retain existing debit/compensation semantics.
- [ ] Verify reader, writer and delete-only cases and unsaved-to-saved entry navigation.
- [ ] Run affected tests plus `nx typecheck ai`, `nx lint ai --fix`, UI/web typecheck and lint; run generation checks after contract changes.

## Verification budget / exit

Stage 02 implementer owns route parity and service separation. Minimum evidence: targeted HTTP/transport tests and a source review proving controller → responsible service, not controller → old dispatcher. Reuse existing billing and persistence suites unless their owners change. Exit only when current callers have a documented migration path and no product entry point is lost.
