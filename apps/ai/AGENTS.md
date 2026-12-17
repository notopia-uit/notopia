# AI Service (nx: `ai`)

NestJS HTTP backend for BlockNote AI and workspace assistant chat. AI-owned PostgreSQL
stores shared workspace sessions, runs and messages with authorized CRUD/history handlers.
Uses note, authorization and billing gRPC, Meilisearch, and Redis for shared accounting.
Consumes workspace-deletion events for local session cleanup. Session generation persists
history and run outcomes; the saved-history UI is mounted on the web assistant routes.

Service overview and local setup: [`docs/src/services/ai/index.md`](../../docs/src/services/ai/index.md).
OpenRouter and OpenCode model configuration:
[`docs/src/services/ai/model-providers.md`](../../docs/src/services/ai/model-providers.md).

## Modules

| Module | Role |
| --- | --- |
| `ai/` | Editor/run/result/cancel handlers, legacy `POST /ai`, runtime validation and AI SDK v6 streams |
| `note/` | User-aware note metadata and workspace lookups over gRPC |
| `authorization/` | Workspace discovery, read/write permission checks |
| `billing/` | Uncached workspace entitlements and live upgrade plan lookup over gRPC |
| `search/` | Workspace-filtered committed content search and bounded indexed content reads |
| `usage/` | Redis Lua: per-user throttle/stream leases, workspace monthly credits, duplicate requests |
| `common/` | Gateway user guard, normalized HTTP errors |
| `database/` | Explicit PostgreSQL entities and transactional message-sequence locking |
| `sessions/` | Authorized CRUD/history, generation admission/checkpoints, run fencing and cleanup |
| `workflow/` | Opt-in runtime, private binding/reconciliation and internal durable assistant; public admission is not cut over |

## Database

`NOTOPIA_AI_DB_{HOST,PORT,USER,PASSWORD,NAME}` are required. Passwords belong in
`.env.local`, not checked-in environment files. AI owns its database and has no foreign
keys to another service's tables. `ai_sessions`, `ai_runs`, and `ai_messages` use local
cascades; every message belongs to a run in the same session.

`synchronize` and `migrationsRun` must remain false. Use the document service's explicit
CLI pattern: `nx run ai:db:migrate|db:revert|db:status|db:generate|db:create`.
Pass a migration path to generate/create and register the resulting class explicitly in
`database/migrations/index.ts`. There is deliberately no schema-sync command.
The build emits `dist/migrate.cjs` separately from `main.cjs`; operators run the former
once before application startup with only database configuration. The AI chart uses one
pre-install/pre-upgrade migration Job, never a per-replica init container. Compose provisions
PostgreSQL on `5436`; local applications still require an explicit migration command.
Application startup never applies migrations. Serialize releases sharing the database;
existing replicas require backward-compatible schema changes, and rollback does not undo DDL.

`lockSessionForAppend` requires an active transaction, locks the workspace-scoped session,
and allocates the next sequence from existing messages. Append under that same lock;
never hold the transaction over model, Redis, gRPC or browser calls. The partial unique
index admits one running/awaiting-client/awaiting-approval run per session. `SessionRunsService` admits the
prompt and run atomically before Redis reservation, then persists checkpoints under the
same parent lock. Never upsert a deleted session or run from a callback.

Readiness checks PostgreSQL and Redis. Startup reads applied migration names without
creating tables; a missing or pending migration fails closed. Liveness is dependency-free
after the application has bootstrapped.

## Workflow foundation

`NOTOPIA_AI_WORKFLOW_ENABLED` defaults to `false`. When enabled, `WorkflowHost`
requires server-side World PostgreSQL/encryption configuration, checks the pinned
migration journal and starts a separate loopback-only listener on 8087. No callback
controller is mounted on public 8086; never expose the private port through a
Service, ingress or generic resume endpoint. Same-host/network-namespace processes
are trusted and require restricted administrative access.

Run the separate `workflow:migrate` / packaged World bootstrap job before workers.
The pinned Graphile queue still runs its own migration check internally; do not
claim that this routine was removed. Normal application migrations remain separate.
Workflow code is plain `.workflow.ts`, transformed by the matching SWC loader and
packaged with `.nestjs/workflow` bundles. Never serialize Nest providers, clients
or secrets. The harmless `workflow-check.cjs` CLI is administrative verification,
not a public tool.

See [Workflow operations](../../docs/src/services/ai/workflow-operations.md) for
keys, private networking, lifecycle, retention and backup ownership. Assistant
public admissions still use Redis; foundation readiness does not authorize runtime cutover.

Stage 05 Task 3 adds `assistant.workflow.ts`, plain generation/resume/checkpoint
steps and `AssistantOrchestrationService`. Existing approval/results/Stop owners
dispatch only already managed records, without a new endpoint. No HTTP admission
creates a durable run yet. Steps resolve clients/secrets locally, recheck live
authorization and the original execution fence, use zero automatic effect retries,
and acquire capacity only while executing. Private wait snapshots, boundary
cursors and consumed decisions stay in World storage, never public history.
Stop fences first; the workflow aborts and awaits provider/tool settlement before
releasing capacity. Completion is checkpointed before its final stream chunk.
`assistant-check` commands are privileged verification, not public admission.
Do not infer safe reconnect/browser replay, actual-provider abort or exactly-once
mutation from the deterministic packaged test. Tasks 4/5 still own attachment
and admission cutover. Kubernetes remains out of scope.

Stage 05 Task 2 adds internal `RunBindingService` / `RunReconciliationService`,
not admission cutover. New nullable fields preserve private reservation/start/
bound phases and one unique World execution. The pinned SDK atomic start hook
is derived from the application run ID; never dispose/reuse that identity as a
workflow wait hook. Reconciliation never reserves credits, starts a model or
refunds uncertain work. It preserves the original deadline, checks revisions
under parent locks and skips the old expiry path only for managed runs.

`ai_workflow_cleanup` intentionally survives session cascades: workspace purge
and idle-session deletion retain minimal cleanup intent so late starts can be
fenced. Do not delete those records before the start-retention window. Call
`requireExecution` before future worker effects, in addition to authorization.
Application rollback refuses active managed runs or retained cleanup intent.

## Shared sessions

`GET/POST /ai/workspaces/:workspaceId/sessions`, `GET/PATCH/DELETE .../:sessionId`,
and `GET .../:sessionId/messages` implement the generated CRUD interface. They use the
gateway identity and recheck current item capabilities on every operation: read for
listing/history, write for create/rename, delete for deletion. Delete does not imply write
or grant cancellation takeover. Unknown/inaccessible workspaces and cross-workspace
session IDs return 404; authorization dependency failure returns safe 503.
Controllers validate create/rename bodies before passing generated request models into
the service. `SessionCapability` names are checked against the authorization response.
`validateSessionIds` validates path UUIDs; it does not fetch records. Mutation lookups
explicitly request `{ forUpdate: true }` within their transaction.

Titles are trimmed and bounded to 200 characters. Creation defaults to `New conversation`;
generation admission derives a deterministic title from the first prompt. Rename requires the
current version under a session row lock. Deletion takes that same lock and rejects
running/awaiting-client/awaiting-approval runs with 409; idle deletion cascades runs and messages.
Session cursors preserve PostgreSQL microsecond activity ordering with ID tie-breaking.
Message pages select newest sequences and return each page chronologically.
History is render-only; do not restore tokens or execute its saved tool parts.

`NOTOPIA_AI_KAFKA_BROKERS` is required. Client/group defaults are `ai` and
`ai-workspace-cleanup`; keep the group stable across replicas sharing the database.
The consumer reads `events.integration.note.workspace.deleted` using the generated
shared payload. Cleanup is idempotent and cascades even live runs. Failures propagate for
retry; invalid payloads are logged without exposing content. Late checkpoints must lock
and find an existing session, never upsert one. Revision checks fence late callbacks after
cancellation, reconciliation or deletion.

`POST .../:sessionId/messages` requires write access and accepts only one new user
`message`, optional `noteId` and supported `toolDefinitions`; never accept replacement
history or client authorship. Load validated, bounded model context from PostgreSQL.
`session-transcript.ts` strips transient task events, credentials and live document
snapshots. Saved unresolved tools are display-only, not fresh model/browser requests.

In-repository UI callers use split routes, with paired session/run path bindings.
Legacy `POST /ai` remains a compatibility adapter using body `sessionId` and `runId`.
Handlers expose
`POST .../:sessionId/runs`, `POST .../runs/:runId/client-results` and
`POST .../runs/:runId/cancel`. Both durable state and Redis must match the
workspace/session/run/initiating user. Redis remains the authority for one-shot tokens,
expected calls, deadline/steps and accounting. Its revision is separate from the database
revision. Stateless requests retain their existing path.

Run-bound terminal cancellation is a no-op only with a matching, still-valid Redis
task proof and current write/initiator authorization. Missing/expired task proof returns
409; a run ID alone does not authorize cancellation. Missing scoped runs return 404,
other initiators 403, and stale continuation state 409.

Persist partial output in bounded checkpoints, server-tool outcomes, handoff and validated
browser results, and terminal outcomes. Save the handoff before publishing a continuation
token and the terminal outcome before emitting a successful stream finish. Database/Redis
writes are not atomic: failed persistence stops generation and attempts task invalidation;
failed compensation is logged and falls back to lease reconciliation. Never refund an
uncertain started generation. The original admission deadline is not extended.
Run-bound browser continuation metadata must include the trusted task owner's
`sessionId` and `runId`, as well as its original deadline. The runner rejects
missing or mismatched bindings; do not relax that fence to accommodate a ticket
that omits them.

Expired active runs reconcile to interrupted on access and in batches of at most 100 on
a 15-second periodic sweep. Each mutation rechecks under the parent lock across replicas.
Reconciliation does not resume model work or restore an editor review.

## Request flow and context

Browser → Traefik JWT middleware → AI handler → LLM → AI SDK SSE response.
There is no web proxy. `GET /ai/health` (alias of `/live`) and
`/ai/health/{live,startup,ready}` remain unauthenticated.

`POST /ai/editor/generations` delegates to `EditorGenerationService`; saved run
admission, results and cancellation delegate directly to their respective services.
`AssistantRuntime` contains the legacy model/checkpoint/handoff loop, not Workflow.
Individual read factories and trusted context/guards live under `ai/tools/`;
`create-tools.ts` composes tool sets explicitly, adding workspace discovery only for
general chat. `createAssistantTools` owns all assistant registration: writer-only
open-note and target-bound, allowlisted document operations. The stream consumes
the prepared tool set without adding tools. The browser open-note definition lives
under `tools/browser/`; `authorize-editing-target.ts` rechecks the target before
publishing a pending call. `workspace-note.ts` owns shared scoped read lookups,
separate from the execution/error wrapper.
`AiRequestContext` owns shared trusted context; `AiStreamResponse` owns request-bound
timeout/disconnect/piping. `AiService` is only the temporary legacy `POST /ai`
dispatcher. The legacy session-message handler delegates to admission too.

Stage 04 Task 1 extends `POST .../:sessionId/runs` with a closed alternative body:
`{ runId, taskId, approvalId, approved }`. One pending backend approval is allowed per
round; the backend fails closed on unexpected multiplicity rather than discarding
other decisions. Browser-result batches remain unchanged. `parseRunRequest` validates
scope, strict purpose separation, a bounded native approval ID and request bytes.
Decisions dispatch directly to `AssistantApprovalService`, not admission.
The legacy POST messages alias remains prompt-only. No dedicated approval endpoint
exists. Task 2 adds Redis approval registration/read/claim primitives and the
`awaiting-approval` run projection, including explicit constraints/index migration
`database/migrations/1797292800000-AwaitingApproval.ts`. Atomic claims bind owner,
session/run, approval ID and revision; preserve deadline/steps; retain identical/conflicting
decision outcomes until task expiry. Input and preview stay separate, and nested input
JSON remains opaque to Lua to preserve arrays. Cancellation fences pending approval too.
Task 3 connects native SDK approval to these primitives: actionable tool/approval
chunks are buffered until Redis registration and the PostgreSQL checkpoint succeed.
The owner checks live session write access and initiator, reconstructs native decisions
from server-owned history, claims atomically, checkpoints and reacquires a continuation
lease without another debit. Post-claim failures terminate/fence rather than retry
uncertain work. `guardApprovalTools` checks exact stored input, live access and Redis
running-state/revision/decision fencing before an approved executor starts.
History retains sanitized native approval parts for display, not executable reload state.
Only deterministic test composition registers a sensitive backend tool; production
reads/browser handoffs are unchanged. Task 4 connects native automatic submission to
the existing UI transport and live runner lifecycle. Task 5 renders bounded approval
cards with native callbacks, live-only controls and display-only historical attribution.
Approval does not accept, discard or commit editor proposals. No sensitive product
tool is enabled. Task 6 closed the scoped security/regression review with a final
196-test real PostgreSQL/Redis pass and zero skips; this does not authorize
Workflow adoption, a product mutation or production rollout.

Approval registration, execution/retry limits and the future Workflow replacement
boundary are documented in `HOW_TO_ADD_TOOLS.md`. Use literal `needsApproval: true`
for separately authorized sensitive backend factories; current unmarked unknown
names classify as automatic, not automatically risk-reviewed. New sensitive tools
must not reuse known read/browser names. Decision consumption is not exactly-once
external I/O; no mutation retry without the owning service's idempotency contract.

Admission, browser-result and approval owners prepare their own stream inputs.
Approval preparation returns the current decided assistant message explicitly as
`assistantMessageToContinue`; the common stream must not infer request purpose from
Redis decision flags. `streamAssistantTask` coordinates one HTTP segment.
`stream/transcript.ts` owns snapshot recording, `stream/approval-request.ts` owns
buffered approval chunks, and `stream/browser-handoff.ts` owns authorized editor calls.
The outgoing response can request either kind of handoff regardless of its entry path.
`SessionRunsService.controlBinding` checks scope/initiator even for terminal retries;
it does not cancel or resume a run. Approval preparation validates only the current
assistant response, never searches older responses for a matching approval.

Name run creation explicitly: controller/admission `createRun`, result owner
`resumeRun`. Assistant inputs live in `assistant-input.ts`, without editor-mode
flags. `createFromConversation` is the admission path for server-loaded history
and legacy sessionless input. The legacy dispatcher converts its editor-shaped
envelope before entering admission. Owners prepare work explicitly; runtime
`stream` accepts a prepared task, binding, release and authorized tool context,
never a request-body union or preparation callback.

Requests contain `messages`, optional BlockNote `toolDefinitions`, and context supplied as
`workspaceId`, `noteId`, or `X-Workspace-Id`. Conflicting contexts are rejected. `noteId`
is resolved using a user-aware note RPC. Without explicit context, exactly one accessible
workspace is required; zero or multiple workspaces return 400 `workspaceRequired`.
The web assistant binds workspace/session/run in route paths; editors (including previews)
send noteId through the shared UI transport. Legacy clients need explicit context; do not infer billing from prompt text,
attached note labels, a model tool argument, or an untrusted Referer.

HTTP trusts gateway-injected `x-forwarded-id`; the backend must not be exposed to untrusted
traffic bypassing Traefik. User ID is the throttle key. Forwarded client IP is not used:
a trusted proxy chain has not been configured for this service.

## Billing and accounting

Billing owns subscriptions and resolves `ai_credits_monthly`. AI fetches it on every generation
(no entitlement cache or subscription-event consumer). Missing quota means zero, `-1` means
unlimited. Permission is checked before billing. Billing failure → 503
`billingServiceUnavailable`; exhausted quota → 402 `planLimitExceeded` with the same
`details` shape as note/document (`kind`, `key`, `current`, `max`, `requiredPlan`) and `resetAt`.
Upgrade options come from billing's `ListPlans`, not hardcoded quota values. `requiredPlan()`
returns the cheapest tier whose live `ai_credits_monthly` exceeds the exhausted limit; it never
invents a tier. A missing/invalid plan limit, or no tier above the current limit, fails closed
with 503 `billingServiceUnavailable`.

Policy: one credit per accepted generation, including server tool steps. Usage resets at
00:00 UTC on the first of each calendar month, not the payment-provider renewal date (the
current gRPC contract has no billing-period fields). A reserved credit is refunded only on
confirmed failure/cancellation before generation starts. Once started, provider errors,
timeouts and client disconnects retain the charge, because provider work may have occurred.
A crash or uncertain Redis write is conservatively not refunded automatically.

Last user message IDs deduplicate requests per user/workspace/month. A duplicate returns 409
without another debit or replaying a response. Retry/regenerate with a new user message ID.
Initial requests must end with a user prompt. Workspace assistant requests opt in with
`assistantMode: true`. Their tool-result continuations use `action: 'continue'`, a one-shot
Redis token, and exactly the recorded tool results; replacement history is rejected.
Continuations acquire rate/concurrency leases without another monthly debit or billing check.
The original deadline and cumulative model-step budget remain fixed. `action: 'cancel'`
invalidates a task between streams. See `docs/ai/ASSISTANT_NOTE_EDITING.md`.

`NOTOPIA_AI_REDIS_URL` is required: the service refuses to boot without it. It must point to a
dedicated, persistent, **noeviction** Redis 6.2+. There is no in-memory fallback for quota
accounting; a down Redis fails `/ai/health/ready` with 503 and returns 503 `aiUsageUnavailable`
to requests. Liveness never checks Redis, so an outage drains traffic without restarting pods.
The Lua scripts use multiple keys and require standalone Redis (not Redis Cluster).
Counters/deduplication survive until seven days after the month resets; active stream leases
expire after the bounded request timeout plus a grace period.
Redis loss can lose usage history: persistence/backups are an operational requirement.

## Tools and errors

Read `HOW_TO_ADD_TOOLS.md` before adding tools. All server tools recheck workspace read access
at execution. Search is filtered by validated workspace ID and results pass live note
permission/trash/workspace checks. Indexed content may be stale and is never advertised as
live document content. No tool calls another service's public REST API.

Only BlockNote `applyDocumentOperations` client definitions are accepted, and require write
permission at admission. Execution is client-side, with document authorization enforced by
Hocuspocus. General chat includes workspace discovery; editor requests omit that tool.
Do not set `toolChoice: 'none'` or force a tool call.

Before response headers, errors are JSON `{ code, message, ... }` with 400/401/402/403/409/
413/429/503/504 as appropriate. 429 includes `Retry-After`. After headers, provider errors use
AI SDK stream error parts with a safe message; server tool failures are sanitized before
AI SDK serializes them. The shared UI transport normalizes HTTP JSON into readable errors for workspace chat and BlockNote. Remote file parts are rejected to avoid server-side URL fetches.

Pino HTTP wraps errors before custom serialization. `common/error-serializer.ts` unwraps
`err.raw` to retain the original message, stack and HTTP status; do not stringify the wrapper.

## Configuration and checks

AI uses service digit **6**: HTTP and health share port `8086`; dedicated Redis is
published on `6376`, PostgreSQL on `5436`. Keep defaults, `.env`, Dockerfile and Traefik
aligned when changing ports. The image must contain both entrypoints and production
`typeorm`, `pg` and `kafkajs`; Docker build checks these artifacts/dependencies.

Before a direct Docker build, run `nx run ai:prune --configuration=production`.
This builds the service and prepares its deployment manifest, lockfile and copied
workspace modules. The existing `docker:build` target already depends on this
step, as do the other backend services. Build `apps/ai/Dockerfile` from the
repository root. Its pnpm 10.33.2 frozen production install is verified against
fresh Nx prune output; do not substitute the intermediate build-only manifest
or add a custom lockfile rewrite.

Back up AI PostgreSQL and Redis and test coordinated restore. Shared messages can contain
sensitive note content; control access, encryption and backup expiry. Deletion cascades local
rows but not retained backups. There is no age-based retention or automatic generation/review
recovery. Drain traffic and fence/expire active tasks before reopening a restored database.

`NOTOPIA_AI_SERVICES_BILLING_GRPC_URL` joins existing note/authorization endpoints.
Defaults: `NOTOPIA_AI_REQUESTS_PER_MINUTE=20`, `NOTOPIA_AI_CONCURRENT_STREAMS=2`,
`NOTOPIA_AI_TIMEOUT_MS=120000`, `NOTOPIA_AI_MAX_OUTPUT_TOKENS=4096` (per model step),
`NOTOPIA_AI_MAX_STEPS=10`. The timeout covers setup and generation. Model credentials remain
`NOTOPIA_AI_LLM_{BASE_URL,API_KEY,MODEL}`.

- `nx typecheck ai`, `nx lint ai --fix`, `nx test ai`
- Real Redis integration tests: `AI_TEST_REDIS_URL=redis://localhost:16385 nx test ai --skip-nx-cache`.
  Tests use a random key namespace and remove only their own keys. Without the URL, Redis
  integration cases are skipped. Do not point tests at production.
- Real PostgreSQL tests: set `AI_TEST_POSTGRES_URL` to a disposable PostgreSQL server
  login with `CREATEDB`, then run `nx test ai --skip-nx-cache`. The suite creates a random
  `ai_test_*` database, migrates/reverts/reapplies it, tests independent-connection races,
  and drops only that database after closing its connections. Never use production.
  Without the URL, the database integration cases are skipped, not established.
- Set both test URLs to exercise durable browser handoff/continuation with real PostgreSQL
  and Redis plus a controlled model. Orchestration fault-injection tests run without these
  services, but do not prove cross-store behavior or SQL atomicity.

Keep `@ai-sdk/openai-compatible` on v2 while BlockNote pins AI SDK v6. Config tokens are
Symbols: `ConfigService.get(SERVICES_CONFIG)` versus `@Inject(servicesConfig.KEY)`.
