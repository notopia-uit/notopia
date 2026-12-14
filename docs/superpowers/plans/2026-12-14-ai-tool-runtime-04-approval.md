# AI Tool Runtime 04 — Native Approval Implementation Plan

**Goal:** Add secure native approvals without confusing them with editor review.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-04-approval-design.md).
**Depends on:** Stages 01–03.
**Architecture:** SDK-native approval, application-owned policy/pending state/authentication, per-action presenters.

### Task 1: Define approval contract and server-owned pending state

**Files:**

- Create `api/ai/paths/workspaces_{workspaceId}_sessions_{sessionId}_runs_{runId}_approvals_{approvalId}_decision.yaml`, schemas/parameters under `api/ai/components/`; modify `openapi.yaml`.
- Create `apps/ai/src/ai/approval/{approval-policy,approval.types,approval.service}.ts` and `assistant-approvals.controller.ts`.
- Modify task/run state types, persistence and migrations under `apps/ai/src/database/` as required; register migrations explicitly.

**Interfaces:** Pending approval with exact owner/call/input/revision/deadline; approve/deny submission; stable duplicate outcome; SDK-selected approval representation.

- [ ] Define the current tool policy matrix: reads automatic, no production mutation enabled, test-only sensitive tool for protocol verification.
- [ ] Design one authoritative pending/decision store for the pre-Workflow runtime, with atomic decision consumption and stage 05 migration/removal mapping.
- [ ] If introducing `awaiting-approval`, update all active-run indexes, admission/delete checks, reconciliation and response mappings so a waiting run still blocks another run.
- [ ] Specify safe 404/409/expired/dependency-failure behavior without leaking inaccessible calls.
- [ ] Generate with `nx gen api`, lint contracts and add only required explicit database migrations.

### Task 2: Connect SDK approval to authenticated application decisions

**Files:** Modify `assistant-runtime.ts`, tool composition, `assistant-stream.ts`, `approval.service.ts`, `assistant-approvals.controller.ts` and session transcript sanitization.

**Interfaces:** Version-selected native approval request/response; exact pending call validation; one-shot decision claim and resume.

- [ ] Record pending approval before exposing its actionable stream event.
- [ ] Authenticate the initiator and recheck live write access; compare current stored call/input/revision/deadline before consuming a decision.
- [ ] Preserve original tool input across schema transformations; do not sign or compare a different normalized payload accidentally.
- [ ] Handle duplicate and conflicting decisions atomically across replicas; resume once without another credit debit.
- [ ] Ensure denied, expired, cancelled and stale requests cannot execute; propagate failures instead of treating them as approval.
- [ ] Sanitize saved approval parts and attribution; exclude live credentials and hook handles.

### Task 3: Add approval UI separate from client executors

**Files:** Create `packages/ui/src/components/assistant-approval.tsx` and `packages/ui/src/lib/assistant/approvals/{approval-presenter,approval-transport}.ts`; modify `assistant-view.tsx`, protocol/history rendering and hook wiring. Add per-action presenter files only when an action is selected.

**Interfaces:** Typed approval card with bounded server preview; approve/deny callback via authenticated endpoint; pending/deciding/approved/denied/expired states mapped to the selected SDK.

- [ ] Show the precise target/effect and remaining validity; disable controls while deciding and on terminal states.
- [ ] Route native approval responses through the application endpoint, not an unauthenticated hook URL or generic prompt message.
- [ ] Keep backend execution out of browser handlers; no mutation fetch in a presenter.
- [ ] Keep Accept/Discard and Commit controls independent in copy, state and tests.
- [ ] Render historical approvals without active buttons that can resume saved tool parts.

### Task 4: Adversarial approval verification

**Files:** Create `apps/ai/tests/approval.spec.ts`, UI approval tests and a test-only sensitive tool fixture; extend session-generation/access tests.

- [ ] Reject another user, cross-workspace/run/call IDs, modified input, revoked access and expired approval.
- [ ] Double-submit approve concurrently: one resume/side effect; approve-versus-deny race has one stable winner.
- [ ] Deny: zero executor invocations; stop-before-decision: no revival or additional debit.
- [ ] Simulate persistence failure before publishing approval and after decision claim; verify fenced recovery/compensation, not silent success.
- [ ] Verify approval does not Accept, Discard or Commit document proposals.
- [ ] Run relevant API/UI tests and affected typecheck/lint.

## Verification budget / exit

Stage 04 implementer owns authorization and one-shot decisions. Use deterministic sensitive-tool counters plus real-store concurrency for atomicity; a UI click test alone cannot establish it. No real mutation tool is required or authorized. Exit requires exact-call, initiator-only decisions, denial safety, native UI states and preserved accounting.
