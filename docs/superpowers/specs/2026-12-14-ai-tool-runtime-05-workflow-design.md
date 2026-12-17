# AI Tool Runtime 05 — Durable Workflow Design

**Status:** Task 1 foundation completed with separate authorization on 2026-12-16.
The actual image contains transformed calls and prebuilt bundles; opt-in private
workers, separate CLI migrations, readiness and operational guidance
are verified. It is disabled by default. Assistant runs still use SDK 6/Redis;
Task 2 binding/reconciliation was separately completed on 2026-12-17.
Task 3 backend orchestration was separately completed on 2026-12-17.
Tasks 4–6 have not started; public admission remains on the legacy Redis runtime.
The broader Stage 01 production gate remains NO-GO,
including real-provider cooperative cancellation. This is not rollout approval.
**Scope update (2026-12-17):** Kubernetes changes are **UNDONE / out of scope**
at the user's request. No Workflow chart option or migration Job is retained;
Kubernetes integration requires separate ownership and authorization.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-05-workflow.md).
**Depends on:** Stages 01–04.

## Ownership and data

Workflow becomes the single authority for live assistant orchestration, waits, resume and cancellation. PostgreSQL application records retain sessions/runs/messages and user-visible outcomes; Redis retains quota/deduplication/rate/concurrency accounting. Remove the legacy Redis task/token machine from assistant execution rather than running both indefinitely.

Application records bind `workspace/session/run/initiator` to a workflow execution identity, budgets, pending-call references and fencing revision. Runtime hooks are private implementation details, not public browser credentials. Workflow histories/streams may contain sensitive content and need access, retention, encryption and restore policy.

Task 2 adds private reservation/start/bound phases and a unique runtime identity.
The pinned SDK's atomic start hook is derived from the application run ID and
retained through its original deadline plus one day; it is not a public token.
Unknown accounting/start results are preserved, never speculatively recharged or
refunded. Deadline-aware reconciliation projects only after parent locking and
revision checks, with rotating bounded scans. Minimal cleanup tombstones survive
session deletion to fence racing execution starts; no session is recreated.
Task 3 wires these adapters into the internal durable assistant, with private
wait/decision streams and cooperative generation cancellation. Existing public
continuation owners dispatch only records already managed by Workflow. Public
admission is not cut over; reconnect and removal of legacy authority remain later tasks.

The editor-generation path stays request-bound. Existing session history remains render-only.

## Execution boundary

Workflows and steps use plain serializable contracts. Do not pass Nest services, request objects, closures, open sockets, model clients or secrets as arguments. Step adapters resolve infrastructure/configuration server-side and construct plain clients using the approved integration.

Distinguish replay-safe reads from side effects. Workflow durability does not make a mutation exactly-once. No non-idempotent mutation may be automatically retried until stage 06 proves its owning-service contract.

## Lifecycle

1. Admit prompt/run under existing session locking and reserve one generation credit.
2. Start/bind exactly one workflow execution using a stable admission identity.
3. Stream bounded progress and persist sanitized application checkpoints with revisions.
4. Suspend on native approval or browser action; preserve Stage 04's native client response and existing authenticated run-route decision envelope, without a dedicated approval endpoint. The application validates the exact pending call and resumes Workflow privately. Browser results retain their separate existing route.
5. Recheck live authorization at every effect boundary. Resume acquires necessary execution leases without another monthly debit.
6. Finalize application outcome before publishing successful completion. Late callbacks cannot recreate deleted sessions or override a newer fence.

Admission/start/checkpoint/finish span stores and are not atomic. Persist explicit start/bind/outcome states and reconcile uncertain results using stable identities. A runtime outage must not trigger a new run or speculative refund.

## Disconnect, reconnect and browser safety

Target policy: an HTTP disconnect detaches an assistant viewer, not automatically the durable run. Explicit Stop is the cancellation request. Editor generation retains abort-on-disconnect.

Expose authorized status and reconnectable stream only after stage 01 proves ordering/cursors or equivalent replay semantics. Reconnect may replay display events, never browser effects. Historical messages cannot become a work queue. Pending browser actions require an authenticated fresh live handshake and the current owner; if no safe live editor can execute them before deadline, interrupt rather than silently recreate a review or replay document operations.

Transport details and UI cleanup behavior must be demonstrated before cutover. If the selected runtime cannot provide safe reconnect, stop and request a reviewed policy change; do not silently fall back to abandoned background work.

## Cancellation and deadlines

An authenticated initiator Stop first fences new work, then signals cancellation/abort and awaits the active branch settling where supported. Pending approvals/actions cannot resume. Forward abort to cancellable model/gRPC/search I/O. Browser revisions continue guarding queued document operations.

Cancellation cannot undo completed mutations or remote work already accepted. Preserve applied browser suggestions for explicit review; do not equate cancelled generation with discarded document changes.

Keep fixed admission deadline and cumulative step budget unless the user approves a separate bounded human-wait policy. Release active compute leases while waiting if the accounting model supports it; waiting is still one active session run. A deadline cannot be extended by reconnect, approval or worker restart.

## Operations and migration

Use the stage 01 selected self-hosted integration, not assumed Vercel hosting. Own controlled migrations, readiness, workers, shutdown, callback networking, persisted streams, backups/restore and retention. Application startup must not silently apply schema changes.

Quiesce/fence old tasks before routing new assistant work to Workflow. Do not migrate opaque legacy tokens into durable hooks. A rollback must stop/fence Workflow executions first; old and new runtimes cannot both own the same run.

## Exit

Restart/resume, exact-call waits, reconnect, cancellation and cross-store recovery are proven on real backing services and built artifacts. Legacy live-task code/routes are removed from active assistant execution; accounting and history invariants remain.
