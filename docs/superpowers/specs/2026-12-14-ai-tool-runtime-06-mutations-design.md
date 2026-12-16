# AI Tool Runtime 06 — Retry-Safe Mutation Design

**Status:** Proposed safety boundary. Real product-tool implementation blocked pending user selection.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-06-mutations.md).
**Depends on:** Stages 03–05.

## Scope

Define how a future sensitive backend tool can safely survive approval waits, retries and uncertain remote outcomes. Create/move are illustrative candidates, not permission to add either tool. Do not build a speculative generic mutation engine or unused database tables without a chosen use case.

## Stable execution identity

One logical tool call receives a server-owned operation identity bound to actor, workspace, run, tool and exact approved input. Runtime retry, duplicate approval delivery and response-loss recovery reuse that identity. A distinct intentional call receives a distinct identity.

For a hypothetical create: success followed by lost response must return the already-created note on retry, not create another note. A new intentional create may create another note. This is idempotency, not a claim that network delivery is exactly-once.

## Owning-service requirement

The service committing the domain change must atomically record operation identity, request binding and durable result with the mutation. An AI-local cache alone cannot close the gap between remote success and local response loss.

Reuse an existing suitable gRPC contract if verified; otherwise propose a contract-first extension in `proto/note/` and generated packages. No internal public REST calls and no direct writes into another service's database.

The contract must define concurrent duplicate handling, mismatched identity/input, result retention/expiry, authorization of stored-result reads, transaction/event consistency and uncertain outcome lookup. TTL expiry must not quietly make an old retry a fresh mutation.

## Execution sequence

1. Validate target and prepare an authorized, useful preview.
2. Obtain exact-call native approval.
3. Recheck actor access, live target workspace/trash state, destination permission and relevant version preconditions.
4. Recheck run cancellation/deadline fence before issuing the operation.
5. Execute through the owning-service idempotent boundary.
6. Persist a bounded typed result/audit reference and continue.

Keep retryable infrastructure failure distinct from denial, stale precondition, invalid input and uncertain remote outcome. Cancellation cannot undo a committed mutation; surface completed effects even when later generation is cancelled.

## Concurrency and audit

Use operation-specific version preconditions where necessary; idempotency does not prevent two different logical operations racing. A multi-action run is not an atomic transaction across services. Do not promise automatic rollback of earlier completed actions.

Audit references include actor, run/call/operation, target, decision and outcome without copying unnecessary note content or credentials.

## Acceptance

The chosen tool must pass duplicate/concurrent call, lost response, revoked access, stale destination/precondition and cancellation races on the real owning-service transaction boundary. Until a tool is selected, exit is an explicit blocked vertical slice and documented requirements—not an invented product feature.
