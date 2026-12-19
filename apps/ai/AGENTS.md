# AI service (nx: `ai`)

NestJS backend for BlockNote generation and the workspace assistant, using AI SDK 6.
Read [service setup](../../docs/src/services/ai/index.md),
[Workflow operations](../../docs/src/services/ai/workflow-operations.md) and
[`HOW_TO_ADD_TOOLS.md`](./HOW_TO_ADD_TOOLS.md) for their respective concerns.

## Responsibilities

| Directory | Owns |
| --- | --- |
| `ai/` | Editor/run/result/approval/cancel handlers, observations and SDK streaming |
| `workflow/` | Durable coordination, step-local clients, execution binding and reconciliation |
| `sessions/` | Authorized CRUD/history, admission and revision-fenced checkpoints |
| `database/` | Application entities, migrations and session-row locking |
| `usage/` | Redis quota, deduplication, throttle and execution leases |
| `note/`, `authorization/`, `billing/`, `search/` | Service adapters |
| `common/` | Gateway identity and safe errors |

## Main flow

1. `AssistantAdmissionService.createRun` checks admission availability and scope,
   then persists one user prompt/run through `SessionRunsService`.
2. `AssistantOrchestrationService` loads server history, reserves once and starts
   or recovers the uniquely bound Workflow execution.
3. `assistant.workflow.ts` coordinates generation, private waits, Stop and one
   original deadline. Generation/resume steps use `assistantResources` to construct
   local clients; never serialize clients, Nest providers or secrets.
4. `streamAssistantTask` runs one SDK segment. Its transcript, approval buffering
   and browser handoff helpers live under `ai/stream/`.
5. Approval/result owners validate the request and delegate to orchestration.
   It rechecks initiator, access, exact pending calls and deadline before private
   hook delivery. Continuations acquire capacity without another debit.
6. Stop saves the application fence before notifying the workflow. Active provider
   and tool branches settle before capacity release. Terminal status is saved
   before the final successful stream chunk.

`POST .../sessions/:sessionId/runs` accepts either one new user message or
`{ runId, taskId, approvalId, approved }`. Results and cancellation use their own
run-bound routes. No separate approval endpoint, stateless assistant or legacy
`POST /ai`/session `POST /messages` remains. `GET /messages` is history only.
Editor generation remains separate at `POST /ai/editor/generations`.

## State and authorization invariants

- Workflow is the sole assistant execution authority. PostgreSQL owns conversation
  records/projections; Redis owns accounting, not assistant tasks or resume tokens.
- Trust only gateway `x-forwarded-id`; restrict direct backend access. Never derive
  identity or billing scope from model arguments, labels or Referer.
- Check current capabilities, not role names: read for history/observations,
  write for create/rename/send, delete separately. Continue/approve/cancel also
  require the initiating user. Delete does not grant takeover.
- Path workspace/session/run and any workspace hint must agree. Inaccessible
  scoped resources return 404; dependency failures fail closed.
- Admit one active running/awaiting-client/awaiting-approval run per session.
  Lock the workspace-scoped parent row inside every append/mutation transaction;
  never hold it over model, Redis, gRPC or browser calls.
- Check revisions and live execution binding before effects. Never upsert deleted
  records or revive a cancelled/expired run from a callback.
- Persist pending context before actionable chunks. Private hooks, pending inputs,
  boundary cursors and consumed decisions stay in World storage.
- One pending backend approval per round; reject multiplicity. Native decisions
  are reconstructed from the current server-owned assistant response.
- History/observations are sanitized, display-only snapshots. Never restore
  credentials, document snapshots, pending executors or editor forks from them.
- SDK reconnect is disabled. Assistant disconnect/dispose detaches local work;
  explicit Stop cancels the server run. Editor disconnect aborts its request.
  Approval, Accept/Discard and Commit are distinct.

`RunBindingService` records reservation/start/bound phases. The SDK start identity
is derived from the application run ID; never reuse/dispose it as a wait hook.
Reconciliation preserves deadlines and never starts a model, recharges or refunds
uncertain work. `ai_workflow_cleanup` survives session deletion intentionally:
retain it through the start-identity window to fence late starts.

## Billing and tools

- Check access before billing. Billing gRPC supplies live `ai_credits_monthly`;
  missing means zero, `-1` unlimited. Fetch upgrade plans from billing, not constants.
- Charge one credit per generation, including tools/continuations. Deduplicate the
  original user message ID per user/workspace/month; retries need a new prompt ID.
  Monthly accounting resets at 00:00 UTC on the first, not subscription renewal.
- Refund only confirmed pre-start failure where supported. Never automatically
  refund started or uncertain work. Deadline and cumulative steps never extend.
- Redis must be dedicated, persistent, standalone 6.2+, AOF and noeviction.
  Multi-key Lua is not Redis Cluster compatible; no in-memory fallback.
- Compose tools explicitly in `ai/tools/create-tools.ts`. All server tools recheck
  live access; search hits also pass live note/trash/workspace checks. Indexed
  content is committed and may be stale.
- Only supported BlockNote `applyDocumentOperations` definitions are accepted.
  Browser execution uses the authorized collaborative editor. Do not copy its
  executor or replace CRDT review with snapshot rollback.
- Sensitive backend tools require separate authorization and literal
  `needsApproval: true`; none is registered in production. No automatic effect
  retry without owning-service idempotency. Stop cannot undo completed I/O.

## Storage and operations

Use registered migrations; `synchronize` and `migrationsRun` stay false.
`nx run ai:db:migrate` / packaged `migrate.cjs` handles application storage.
World bootstrap is separate. Startup checks schemas, never bootstraps them;
the pinned Graphile worker still performs its own internal migration check.

Both `NOTOPIA_AI_WORKFLOW_ENABLED` and `NOTOPIA_AI_WORKFLOW_ADMISSIONS` default false.
Paused admission returns 503 before a run/debit. Stop old binaries, inventory/fence
legacy tasks offline, then enable; startup rejects active legacy records.
Never delete accounting keys or run both execution authorities.

The private listener binds only `127.0.0.1:8087`; public HTTP/health uses 8086.
Never expose callback routes or wrap privileged `workflow-check.cjs` commands in
HTTP. Same-network-namespace processes are trusted. Require server-side encryption
keys and restrict administrative access. Kubernetes is out of scope.

Session deletion rejects active runs; workspace-deletion Kafka events purge even
active sessions while retaining cleanup intent. Keep the consumer group stable,
use generated shared payloads, propagate failures and fence late callbacks.
Coordinate backups, key history and restore before reopening traffic.

## Build and verification

Run `nx run ai:prune --configuration=production` before a direct Docker build.
Use normal generated deployment output and frozen production install, not an
intermediate manifest or custom lockfile rewrite. The image includes the application,
migration/check CLI and `.nestjs/workflow` bundles.

- `nx typecheck ai`, `nx lint ai --fix`, `nx test ai`.
- `AI_TEST_POSTGRES_URL`: disposable server with `CREATEDB`; tests create/drop their
  own databases. `AI_TEST_REDIS_URL`: disposable Redis. Missing services mean skips,
  not evidence. Never use production.
- The opt-in packaged assistant test requires fresh empty application/World
  databases; it uses ephemeral keys and controlled HTTP/gRPC fixtures.
- Preserve access, quota, cancellation, deletion/recovery and CRDT-review coverage.
  Local HTTP cancellation does not establish external-provider cancellation or
  exactly-once mutations.

Keep the OpenAI-compatible provider on v2 while BlockNote pins SDK 6. Config uses
Symbol tokens: `ConfigService.get(SERVICES_CONFIG)` versus `@Inject(servicesConfig.KEY)`.
Return safe JSON errors before headers and safe SDK errors afterwards; log/propagate
failures without exposing credentials or raw tool errors.
