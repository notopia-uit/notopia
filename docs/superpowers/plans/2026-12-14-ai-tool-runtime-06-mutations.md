# AI Tool Runtime 06 — Retry-Safe Mutation Implementation Plan

**Goal:** Prevent duplicate or unauthorized domain effects when a future tool retries.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-06-mutations-design.md).
**Depends on:** Stages 03–05 and user selection of a concrete tool.
**Architecture:** Server-owned call identity, native approval, live authorization and owning-service transactional idempotency.

## Authorization gate

- [ ] Ask the user to select the first mutation and approve its product semantics.
- [ ] Record name, target/destination rules, preview, permission, limits, preconditions and expected result here.
- [ ] Do not create product handlers, speculative idempotency tables or deployable tools before this gate passes.

**Selected tool:** **None — blocked.**

### Task 1: Investigate the owning-service contract

**Files:** Read `proto/note/`, `apps/ai/src/note/note.service.ts`, `internal/note/AGENTS.md`, `pkg/AGENTS.md` and `docs/src/developer/conventions/go-clean-architecture.md`; inspect the selected command and persistence implementation.

**Interfaces:** Operation identity, exact request binding, authorized lookup/replay, typed committed result and explicit uncertain outcome.

- [ ] Trace the real domain transaction, events/outbox and authorization boundary for the selected tool.
- [ ] Determine whether existing idempotency/version preconditions meet the spec; do not infer from an RPC's name.
- [ ] Record exact Go source files and Nx generation targets after selecting the operation.
- [ ] If a contract extension is required, review retention, error mapping and backwards compatibility before implementation.

### Task 2: Implement the smallest owning-service safety extension

**Files:** Conditional modifications to the selected `proto/note/*.proto`, `internal/note/` command/domain/persistence/query files, explicit migrations and sqlc inputs; generated `pkg/pb/` and `packages/pb/`. Exact operation files must be entered in Task 1 before starting.

**Interfaces:** Atomic operation record + domain effect + durable result; same operation/same input replays; same operation/different input conflicts.

- [ ] Implement transaction-safe concurrent deduplication and authorized stored-result retrieval.
- [ ] Recheck live actor/target/destination permission and required versions inside the appropriate use case.
- [ ] Keep domain event/outbox consistency with the committed mutation.
- [ ] Specify result retention and safe behavior after expiry; never silently execute an old operation as new.
- [ ] Run `nx gen proto`, selected service SQLC/Wire targets only if applicable; never hand-edit generated files or run `go generate`.
- [ ] Run owning-service focused tests and lint.

### Task 3: Add one tool and one approval presenter

**Files:** Conditional create `apps/ai/src/ai/tools/mutations/<selected-tool>.ts`, `packages/ui/src/lib/assistant/approvals/<selected-tool>.ts`; modify tool composition, approval policy, `apps/ai/src/note/note.service.ts` and plain workflow step adapter.

**Interfaces:** Versioned bounded input/preview/output; server-generated operation identity from stable run/call identity; gRPC error mapping.

- [ ] Add only the chosen backend tool; do not put mutation execution in a client action.
- [ ] Generate and preserve one operation identity across workflow attempts.
- [ ] Bind approval to the exact target/input/preconditions; changed actions require a new decision.
- [ ] Recheck live access and cancellation/deadline immediately before the RPC; pass supported cancellation.
- [ ] Resolve uncertain outcomes by operation lookup/retry with the same identity, never a fresh create.
- [ ] Preserve completed-effect results when subsequent generation fails/cancels; do not claim rollback.

### Task 4: Verify the safety boundary

**Files:** Selected owning-service command/integration tests; create `apps/ai/tests/mutation-retry.spec.ts`; extend approval tests and action presenter fixture.

- [ ] Execute duplicate and concurrent attempts with one operation ID: one domain effect, stable result.
- [ ] Drop the response after commit; retry and recover the same result without another effect.
- [ ] Use a new operation ID for a distinct intentional call: apply the product's normal semantics.
- [ ] Change input under the same ID: reject rather than execute.
- [ ] Revoke access after approval or change destination/version: fail before mutation.
- [ ] Cancel before dispatch: no RPC; cancel after remote commit: report completed effect truthfully.
- [ ] Run owning-service integration plus AI approval/retry tests, generated contract checks and affected lint/typecheck.

## Verification budget / exit

Owning-service implementer owns transactional uniqueness/result replay; AI implementer owns approval/binding/fencing; stage 07 assembles rather than duplicates this evidence. An AI mock proves orchestration only, not remote atomicity. If no tool is selected, report this stage as blocked/conditional, not implemented and not a blocker to the read/editor-only runtime rollout.
