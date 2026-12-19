# AI Tool Runtime 05 — Workflow Implementation Plan

**Goal:** One durable assistant execution authority, with safe client attachment.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-05-workflow-design.md).
**Depends on:** Stages 01–04 and separately authorized foundation work.
**Status:** Tasks 1–6 completed in application/local scope on 2026-12-18.
Kubernetes changes were undone at the user's request and remain out of scope.

Workflow now owns assistant execution. Application PostgreSQL retains ownership,
history and run projections; Redis retains accounting. Runtime and admissions
default to disabled. Completion is not production rollout approval: Stage 01's
broader external-provider cancellation gate remains unresolved.

## Task 1: Package the runtime

**Files:** Catalog/manifests/lockfile; `apps/ai/{rspack.config.ts,workflow-loader.cjs,Dockerfile}`,
`scripts/build-workflow.mjs`, `src/workflow/workflow-host.ts`, health/configuration;
`deploy/compose/services/ai.yaml`.
**Interfaces:** Private listener, lifecycle, migration preflight and readiness.

- [x] Pin the compatible Workflow/Nest/Postgres World/SWC packages without upgrading SDK 6.
- [x] Transform call sites and package separate workflow/step bundles using normal Nx prune.
- [x] Resolve secrets server-side; require a valid encryption key history.
- [x] Add controlled World bootstrap, readiness, resource cleanup and bounded shutdown.
- [x] Bind callbacks only to loopback 8087; public AI remains 8086.
- [x] Define [operations and ownership](../../src/services/ai/workflow-operations.md).

The normal pnpm 10 Docker path works after fresh Nx prune. An investigated custom
manifest/lockfile repair script was unnecessary and removed.

## Task 2: Bind application and runtime records

**Files:** Run/cleanup entities and migration; `src/workflow/{run-binding.service,run-reconciliation.service,workflow-execution.service}.ts`;
session lifecycle services.
**Interfaces:** Stable start identity, revision fence, minimal pending reference,
terminal projection and deletion cleanup intent.

- [x] Preserve active-run uniqueness, parent locks and original deadline.
- [x] Record reservation attempt/confirmation without repeating uncertain billing.
- [x] Recover a lost start response or binding through the same private start identity.
- [x] Reconcile bounded rotating batches without replacement starts or speculative refunds.
- [x] Retain cleanup intent across deletion; never recreate deleted application records.

`markWorkflowManaged`, `markReservationStarted` and `markReservationConfirmed`
record database state. Accounting occurs between the latter two; `ensureStarted`
performs the stable SDK start. The reserved `ai:run:<id>` identity is never opened
or disposed as a response wait.

## Task 3: Implement durable orchestration

**Files:** `src/workflow/assistant{.workflow,-orchestration.service,-resources,-state,-stream}.ts`,
`steps/{generate,checkpoint}.workflow.ts`, `settled-model.ts`; approval/results/cancel owners.
**Interfaces:** Serializable owner/context/budget, exact pending response, private
hook delivery and persisted UI stream.

- [x] Use one execution, original deadline and cumulative model-step budget per prompt.
- [x] Persist pending context before publishing actionable chunks.
- [x] Reauthorize exact approval/browser responses before consuming private hooks.
- [x] Reserve one admission credit; acquire capacity only around execution.
- [x] Disable unsafe step retries and guard effects with live binding/permission checks.
- [x] Fence Stop first, abort and await active branches, then persist the terminal outcome.

The workflow coordinates; Node steps construct clients and reuse `streamAssistantTask`.
No Nest container, credential or client is serialized. Private decision journals
record consumption, not successful execution. Public terminal finish follows the
application checkpoint.

## Task 4: Safe observation and attachment

**Files:** Run status/events contracts and generated clients; run-observation
controller/service; UI `assistant/{runner,transport}.ts` and view.
**Interfaces:** Authorized replacement snapshots with application revision cursors.

- [x] Keep read-only observation separate from initiator-only execution controls.
- [x] Recheck access, validate cursors and close bounded observation streams safely.
- [x] Detach on HTTP loss/navigation without replaying tools or restoring a fork.
- [x] Keep explicit Stop and request-bound editor abort.
- [x] Execute actions only from the original live admission/continuation attachment.

The UI uses authorized history polling, not EventSource or SDK executable reconnect.
Unavailable browser targets expire under the original deadline.

## Task 5: Remove the legacy authority

**Files:** Legacy drain/guard and CLI; admission/owner/module wiring; removed Redis
task store, facade services and obsolete API/generated artifacts.
**Interfaces:** Default-off admission gate, offline inventory/fence and rollback procedure.

- [x] Bound legacy inventory and require old binaries stopped before explicit fencing.
- [x] Reject admissions before record/debit while paused or legacy records remain.
- [x] Remove Redis execution/token storage; retain accounting and a noncredential compatibility field.
- [x] Remove `POST /ai` and session `POST /messages`; retain history `GET /messages`.
- [x] Document Workflow drain/fencing before rollback; never run both authorities.

Only disposable storage was drained in verification. No user environment was cut over.

## Task 6: Verify persistence and failure boundaries

**Files:** Workflow binding/execution/orchestration/cutover tests, durable-admission
and observation tests, actual-image fixture and UI/browser suites.

- [x] Restart a persisted wait and resume once with unchanged deadline/debit.
- [x] Fail interrupted active generation rather than automatically replaying effects.
- [x] Inject reservation/start/bind/checkpoint faults and retain truthful uncertain outcomes.
- [x] Verify Stop, expiry, exact decisions, deletion fences and no record resurrection.
- [x] Observe/reconnect without document effects or private credentials.
- [x] Verify actual public routes, private callback isolation and affected builds/checks.

## Closure evidence

Recorded before later duplicate-test pruning:

| Evidence                                           | Result                                                                                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Real PostgreSQL/Redis plus actual-main image suite | 181 tests, 24 files, zero skips                                                                    |
| UI suite                                           | 92 tests                                                                                           |
| Contract and web-route tests                       | 9 tests                                                                                            |
| UI browser                                         | Real BlockNote/Yjs, concurrent-edit review, approval cards and no history writes                   |
| Web browser                                        | Navigation/history pass; saved tool executions remain zero                                         |
| Checks                                             | API generation/lint, AI/UI/web typechecks/lint, actual image, web/docs builds and diff checks pass |

Raw closure logs: `tmp/ai/stage05-completion-*`. Image tests use controlled
OpenAI-compatible HTTP/gRPC servers with real stores, not an external model or
product mutation. Task 1's unchanged private listener additionally has real-gateway
anonymous/authenticated denial evidence. Earlier controlled live proof established
Authentik/provider/Hocuspocus editing, concurrent-edit Discard, Accept and separate
Commit, but was not a fresh durable-runtime/provider-cancellation proof.

Retired Redis-execution tests were replaced by Workflow SDK, binding, orchestration,
drain, observation and actual-image coverage; historical counts are not added together.
Fault injection does not claim SIGKILL inside a SQL commit. Crash-held leases may
expire naturally; uncertain work is not automatically refunded or force-released.

Cleanup removed only owned proof workers, temporary credentials and disposable
stores. User containers, notes and volumes were untouched. No Stage 06 mutation,
production deployment or Kubernetes change is included.
