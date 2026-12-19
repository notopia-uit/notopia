# AI Tool Runtime — Planning Index

**Status:** Stage 01 investigation and separately authorized Stage 05 Task 1
foundation now pass actual-image Workflow packaging/private-listener checks, real
PostgreSQL restart/resume, full-service readiness, and authenticated gateway
callback exclusion. The earlier real-provider/editor smoke also passed
concurrent-edit Discard, Accept and separate explicit Commit. Real-provider
cooperative cancellation remains unverified, so the broader production gate is
**no-go**. The separately authorized Stage 05 implementation cutover is complete;
this index does not authorize enabling admissions or a production rollout.

Stage 02 Tasks 1–4 were separately authorized and completed on 2026-12-15:
split-route contracts, generated artifacts, owner services, handlers, caller
migration and boundary verification. The legacy runtime is retained and no
Workflow release is approved by that work.

Stage 03 was then separately authorized and completed on 2026-12-15: individual
backend tools, fenced application action dispatch and editor bridge isolation,
with real BlockNote/Yjs regression evidence. Stage 04 Task 1 was subsequently
separately authorized and completed: native decision contract, strict parsing and
existing-route dispatch. Task 2 pending-state primitives and the active-run migration
passed real Redis/PostgreSQL verification (178 tests, zero skips). Task 3 backend
native SDK issuance/resumption was separately authorized and completed, with
193 real-infrastructure tests passing and zero skips. Task 4 was separately
authorized and completed on 2026-12-16: native automatic submission through the
existing transport, retained runner lifecycle, Stop fencing and actual React-hook
browser verification. Task 5 was separately authorized and completed on 2026-12-16:
bounded approval cards, live-only native controls, historical attribution, real
keyboard access and approval/editor-review independence. Task 6 was subsequently
authorized and completed after Docker became available: the final real-store suite
passed 196 tests with zero skips, including concurrent full-service decisions and
executor fencing. Stage 04 passes within the scoped SDK 6/Redis implementation;
live-stack and production limitations remain recorded.
No sensitive product tool is enabled. Stage 01's
production gate remains no-go.

Stage 04 was replanned on 2026-12-15 after SDK 6 transport verification:
native `addToolApprovalResponse` and automatic submission through the existing
run route, with no dedicated approval endpoint. The rewritten spec/plan cover
transport dispatch, server-owned decisions, runner lifecycle and independent
editor review. All six tasks are complete. Stage 05 Task 1 was subsequently
authorized and completed as an opt-in foundation: pinned runtime, actual-image
bundles, private lifecycle, controlled CLI migrations, local Compose and operations
guidance. Its fresh real-store tests passed 206 cases with zero skips. Task 2
was separately authorized and completed on 2026-12-17: private runtime binding,
atomic start identity, revision/deadline-aware reconciliation and deletion cleanup.
Fresh real-store verification passes 223 tests with zero skips; the actual image
also preserves one start identity across forced restart and terminal retries.
Task 3 was separately authorized and completed on 2026-12-17: internal durable
assistant generation, private authenticated continuation, original-budget
accounting, restart recovery and cooperative local-provider HTTP cancellation.
The complete real-store suite plus packaged assistant image test pass:
236 tests across 26 files, zero skips, at that milestone. Tasks 4–6 were then
authorized and completed on 2026-12-18: display-only observation/reconnect,
default-paused durable admission, explicit legacy drain/rollback, and removal of
the Redis task authority and legacy routes. Fresh current verification passes
181 AI tests across 24 files with zero skips, including actual-main image recovery,
Stop, deadline and fail-closed generation crash. Retired Redis execution tests are
replaced, not added to historical counts. UI tests pass 92 cases. Production
admissions remain operator-controlled; no rollout is approved.
Kubernetes work was **UNDONE / removed from scope on 2026-12-17** at the user's
request; no Workflow chart configuration or migration Job is retained.

**Goal:** Prepare the AI assistant for more tools without growing a monolithic backend service or browser runner. Separate responsibilities, adopt native tool approval and a durable Workflow runtime, and establish retry-safe mutation boundaries.

## Delivery sequence

Each stage has a separate design spec and executable implementation plan. Unchecked items remain future work; checked items in Stage 01 refer to its recorded evidence and limitations.

| Stage                                        | Design spec                                                            | Implementation plan                                    | Dependency / exit                                                   |
| -------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------- |
| 01 — SDK and Workflow compatibility          | [Spec](../specs/2026-12-14-ai-tool-runtime-01-compatibility-design.md) | [Plan](2026-12-14-ai-tool-runtime-01-compatibility.md) | Prove compatible versions, build, editor bridge and deployment path |
| 02 — API and service boundaries              | [Spec](../specs/2026-12-14-ai-tool-runtime-02-boundaries-design.md)    | [Plan](2026-12-14-ai-tool-runtime-02-boundaries.md)    | 01; separate editor, assistant admission, results and cancellation  |
| 03 — Individual tools and client actions     | [Spec](../specs/2026-12-14-ai-tool-runtime-03-tools-actions-design.md) | [Plan](2026-12-14-ai-tool-runtime-03-tools-actions.md) | 02; extract both backend tools and browser actions                  |
| 04 — Native approval                         | [Spec](../specs/2026-12-14-ai-tool-runtime-04-approval-design.md)      | [Plan](2026-12-14-ai-tool-runtime-04-approval.md)      | 01–03; authenticated, exact-call, one-shot approval                 |
| 05 — Durable execution and cancellation      | [Spec](../specs/2026-12-14-ai-tool-runtime-05-workflow-design.md)      | [Plan](2026-12-14-ai-tool-runtime-05-workflow.md)      | 01–04; Workflow replaces legacy live-task orchestration             |
| 06 — Retry-safe mutation boundary            | [Spec](../specs/2026-12-14-ai-tool-runtime-06-mutations-design.md)     | [Plan](2026-12-14-ai-tool-runtime-06-mutations.md)     | 03–05; infrastructure contract, then a separately selected tool     |
| 07 — Regression, rollout and extension guide | [Spec](../specs/2026-12-14-ai-tool-runtime-07-verification-design.md)  | [Plan](2026-12-14-ai-tool-runtime-07-verification.md)  | Prior applicable stages; focused evidence and operational handover  |

Stages are review gates, not a requirement to deploy seven intermediate production states. Stage 04 can use the legacy runtime temporarily; stage 05 must remove that runtime as the assistant's orchestration authority before durable execution is enabled.

## Agreed boundaries

- Backend tools execute server reads and mutations. Frontend actions open editors and delegate document operations to the supported BlockNote executor. Approval presenters do not execute backend mutations.
- Approve/Deny precedes a sensitive action. Accept/Discard reviews browser document suggestions. Commit persists a reviewed document through the existing product flow. These are different decisions.
- Approval uses the native SDK response and existing authenticated run transport/route; no dedicated decision endpoint or separate approval transport.
- Prefer one compatible SDK generation, evaluating SDK 7 first. SDK 6 is a deliberate verified fallback; a mixed assistant/editor stack requires demonstrated isolation, not casts or dependency overrides.
- Workflow owns durable orchestration. PostgreSQL retains application sessions/runs/history; Redis retains accounting, throttle and concurrency controls. Do not retain two competing live-task state machines.
- No new create/move/delete tool is selected here. Stage 06 provides safety requirements; its real product-tool slice is blocked until the user chooses one.
- Do not add Slack or Chat SDK. The existing assistant and collaborative editor remain the client.
- Keep permissions, billing, trusted workspace binding, one active run, history sanitization, cancellation fencing, and CRDT review behavior intact.

## Decisions to resolve at gates

1. Exact released SDK, BlockNote, Workflow, Nest integration and World versions; supported application build/artifact format.
2. Whether the documented Nest integration can work safely with this Nx/Rspack build, or needs an explicitly reviewed integration change.
3. Durable stream/reconnect mechanism and disconnect policy. The target is reconnectable backend work without replaying browser effects; inability to prove this blocks cutover.
4. Approval wait budget. Default planning constraint: preserve the current fixed admission deadline and cumulative step limit. A longer human-wait budget requires an explicit policy change.
5. Production viability of the self-hosted World: security, migrations, retention, restore, scale, shutdown and operational ownership.
6. Which first mutation, if any, the user authorizes, and whether its owning service supports transactional idempotency.

## Evidence and documentation rules

Each plan specifies claims, owners, evidence and exit criteria. Runtime verification happens during implementation, not during this planning-only change. Skipped dependency tests are not passes; browser fixtures are not proof of an authenticated live stack.

Read repository and scoped `AGENTS.md` before implementation. Contracts start in `api/` or `proto/`; use Nx generation. New JS dependencies use the workspace catalog. Persist investigation artifacts under `tmp/ai/`, not in rendered documentation.

No unavailable execution skill or automatic delegation is required by these plans. Execute task-by-task only after implementation is authorized.
