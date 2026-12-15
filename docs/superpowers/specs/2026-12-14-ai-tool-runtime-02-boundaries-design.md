# AI Tool Runtime 02 — API and Service Boundaries Design

**Status:** Stage 02 completed on 2026-12-15 under separate authorization: contracts, responsibility-specific services/handlers, caller migration and boundary verification. Legacy runtime retained; Stage 01 production no-go is unchanged. Evidence and reuse limits are recorded in the plan.
**Plan:** [Implementation](../plans/2026-12-14-ai-tool-runtime-02-boundaries.md).
**Depends on:** Stage 01.

## Problem

Previously `AiService` owned context resolution, admission, editor generation,
assistant preparation, continuation and cancellation. It is now only the legacy
`POST /ai` dispatcher; new controllers and the saved-message alias call the
responsible service directly. In-repository UI callers use the split routes;
legacy POST adapters remain for compatibility until the Stage 05 consumer audit.

## Target ownership

| Boundary                   | Responsibility                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------- |
| Editor generation          | Stateless BlockNote generation and its stream lifecycle                                         |
| Assistant admission        | Trusted workspace/session binding, prompt/run admission, history and one-time quota reservation |
| Assistant results          | Validate exact pending browser outputs and resume the owning run                                |
| Assistant cancellation     | Initiator/access checks, fencing and cooperative stop                                           |
| Assistant runtime          | Execute admitted work; legacy adapter temporarily, Workflow in stage 05                         |
| Existing sessions services | CRUD, persistence, parent locks, revisions and safe history                                     |
| Existing usage service     | Quota, throttle and concurrency accounting                                                      |

Shared context resolution and stream response plumbing may be small shared helpers. Do not duplicate billing, authorization or persistence behind new wrapper services with no ownership.

## Contract direction

All assistant run paths are nested under `/ai/workspaces/{workspaceId}/sessions/{sessionId}`:

| Method/path                                             | Purpose / stage                                                      |
| ------------------------------------------------------- | -------------------------------------------------------------------- |
| `POST /ai/editor/generations`                           | Editor stream — 02                                                   |
| `POST .../runs`                                         | New user prompt and run — 02                                         |
| `POST .../runs/{runId}/client-results`                  | Exact recorded browser results — 02; durable transport refined in 05 |
| `POST .../runs/{runId}/cancel`                          | Initiator cancellation — 02                                          |
| `POST .../runs/{runId}/approvals/{approvalId}/decision` | Decision — 04                                                        |
| `GET .../runs/{runId}`                                  | Authorized status — 05                                               |
| `GET .../runs/{runId}/events`                           | Authorized reconnect stream if stage 01 proves this transport — 05   |

Endpoint names are the planning baseline. Stage 01 may require a reviewed transport adjustment, not a hidden compatibility hack. No endpoint is created for every internal server tool.

Run admission accepts only a new user message, supported definitions and authorized note context, not replacement history, acting user or model-supplied billing workspace. Until Workflow cutover, result submission may carry the existing one-shot proof bound to the exact run/action; it must not broaden accepted output or allow arbitrary continuation payloads.

The run identifies the generation; the existing one-shot token binds the current
pending continuation and tool-call IDs match its expected results. No additional
public action/batch ID is required. Stage 05 must preserve equivalent stale/replay
protection when replacing the token mechanism. Submit all exact outputs once;
partial submissions are rejected rather than accumulated.
Cancellation is non-streaming 204 and a no-op for a matching authorized terminal
run, with initiator/access/task checks still enforced. A missing/expired task proof
returns 409 rather than authorizing from run ID alone. Existing routes remain
available until caller migration.

Preserve existing general-chat workspace discovery and editor behavior. Move unsaved assistant entry into a generated, authorized session before run admission; do not silently remove its UI entry or store client history as authoritative.

## Transport boundary

Contract-first YAML remains authoritative. Generated clients serve ordinary JSON operations. AI SDK streams require specialized transport consistent with the existing documented generator exception; generated streaming controllers do not supply piping/abort semantics. Keep explicit runtime validation.

Stage 02 preserves current disconnect cancellation semantics. Only stage 05 may change assistant runs to durable detach/reconnect. Editor generation remains request-bound.

## Transition and invariants

Migrate UI callers with contracts. A temporary legacy route adapter is permitted only during transition, with a named removal task and tests. It must call the same owner services, not retain a second execution path.

Preserve one active run per session, original initiator ownership, admission before stream execution, one debit, independent Redis/database revisions, compensation logging and safe history. No transaction may span model, browser, Redis or gRPC calls.

## Exit

Controllers expose distinct responsibilities; the former large service no longer owns those unrelated flows. UI uses the new boundaries, existing product entry points remain usable, and old route removal is tracked for stage 05.
