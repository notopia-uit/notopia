# AI Tool Runtime 07 — Verification and Rollout Design

**Status:** Proposed.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-07-verification.md).
**Depends on:** Stages 01–05; stage 06 only if a product mutation is selected.

## Claims and evidence owners

| Claim                                                   | Evidence owner       | Decisive evidence                                                    |
| ------------------------------------------------------- | -------------------- | -------------------------------------------------------------------- |
| Selected SDK/editor/runtime packages work in deployment | Stage 01             | Exact matrix, built-image startup, editor/approval compatibility     |
| Routes and services have distinct ownership             | Stage 02             | Contract/HTTP tests and source boundary review                       |
| Tools/actions are modular without behavioral loss       | Stage 03             | Extraction tests and real BlockNote/Yjs fixture                      |
| Approval is authenticated and exact-call/one-shot       | Stage 04             | Real-store concurrent decisions and adversarial identity/input tests |
| Durable recovery, reconnect and stop are safe           | Stage 05             | World/Postgres/Redis restart/fault tests, built deployment routing   |
| Mutations do not duplicate remote effects               | Stage 06 if selected | Owning-service transaction test with response loss and retry         |
| Integrated product remains usable and documented        | Stage 07             | Live authenticated stack smoke and extension/runbook review          |

Reuse evidence only while relevant code, dependency versions, inputs and environment remain unchanged. Do not run overlapping broad suites repeatedly without a changed claim. Required repository lint/build checks still apply.

## Deterministic affordances

Prefer the existing deterministic provider/HTTP/browser fixtures. Add only narrow recurring affordances: controlled call IDs, stop/wait/restart points, side-effect counters, operation-result lookup and sanitized correlated runtime IDs. Keep fault injection test-only; do not add public debug endpoints or a new observability product.

Use isolated Redis and disposable PostgreSQL/World databases. Tests requiring services must clearly distinguish passed, failed, skipped and not run. Never clear a shared developer database to reset a fixture.

## Browser and live-stack separation

The existing browser fixture can exercise real BlockNote/Yjs with simulated transport. It cannot prove real gateway identity, Hocuspocus authorization, billing gRPC or Commit persistence.

Run one focused live smoke through the actual web/gateway/AI/note/document/billing/authorization path with fake or controlled model output where possible:

- Authorized prompt, bounded read tool and original quota debit.
- Open editor only after target authorization and synchronization.
- Review, Stop, Accept/Discard with a collaborator edit preserved; separate Commit verified by a fresh authoritative read.
- Pending native approval fixture or selected tool: wrong user rejected, denial safe, valid decision resumes without another debit.
- Disconnect/reconnect and worker restart without replaying editor operations.

If the live stack is unavailable, document the limit; do not replace that claim with a mocked success.

## Documentation and operational readiness

Update service architecture, endpoint ownership, tool/action extension instructions, approvals, cancellation/reconnect semantics, compatibility pins and deploy/restore procedures. One backend tool, one client action and one presenter example must show their separate roles. Do not add a real product tool only to populate examples.

Rollout requires controlled migrations, private callback exposure, readiness/shutdown checks and a tested drain/fence/rollback path. Deleting a session/workspace must prevent late resurrection; backup retention is separately documented.

## Exit

Every applicable claim is established or explicitly limited with an owner and follow-up. No skipped suite is reported as passing. Stage 06 remains visibly conditional if no mutation was chosen. Implementation completion does not imply unverified production readiness.
