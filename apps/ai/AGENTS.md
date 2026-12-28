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
| `ai/` | Explicit editor/assistant/approval/continuation/cancel routes, validation, tools, AI SDK v6 stream |
| `note/` | User-aware note metadata and workspace lookups over gRPC |
| `authorization/` | Workspace discovery, read/write permission checks |
| `billing/` | Uncached workspace entitlements and live upgrade plan lookup over gRPC |
| `search/` | Workspace-filtered committed content search and bounded indexed content reads |
| `usage/` | Redis Lua: per-user throttle/stream leases, workspace monthly credits, duplicate requests |
| `common/` | Gateway user guard, normalized HTTP errors |
| `database/` | Explicit PostgreSQL entities and transactional message-sequence locking |
| `sessions/` | Authorized CRUD/history, generation admission/checkpoints, run fencing and cleanup |

`ai/tools/tool-registry.ts` is the single registration for server-tool factories,
editor/assistant visibility and saved-history eligibility. The two factory entry
points derive their sets from it; `ToolName` and tool-set types are inferred.
Server factories use `defineServerTool` to expose the same input schema to live
execution and strict history validation, without constructing executable tools
for history lookups. Editor/assistant exposure remains unchanged.
Batches accept at most 10 distinct
note IDs and share a 30,000-character content budget; range reads and literal
search report UTF-16 offsets and indexed text versions. Never treat those versions
as authoritative live document revisions. Do not add parallel tool-name lists or
input schemas in `sessions/session-transcript.ts`.
`getWorkspaceTree` uses the user-aware note gRPC tree query with an optional root
and depth 1–3. Its deterministic 500-node response cap is post-retrieval, not a
database or gRPC payload limit. Preserve depth/truncation metadata; no pagination
or move capability is implied.

## Database

`NOTOPIA_AI_DB_{HOST,PORT,USER,PASSWORD,NAME}` are required. Passwords belong in
`.env.local`, not checked-in environment files. AI owns its database and has no foreign
keys to another service's tables. `ai_sessions`, `ai_runs`, and `ai_messages` use local
cascades; every message belongs to a run in the same session.

`synchronize` and `migrationsRun` must remain false. Use the document service's explicit
CLI pattern: `nx run ai:db:migrate|db:revert|db:status|db:generate|db:create`.
Pass a migration path to generate/create and register the resulting class explicitly in
`database/migrations/index.ts`. There is deliberately no schema-sync command.
The build emits ESM `dist/main.mjs`, `dist/instrumentation.mjs`, `dist/telemetry.mjs` and
`dist/migrate.mjs`; operators run `main.mjs` with the `instrumentation.mjs` hook and
`telemetry.mjs` preloads, and run the database-only `migrate.mjs` once before application
startup without telemetry flags or preload. The AI chart uses one
pre-install/pre-upgrade migration Job, never a per-replica init container. Compose provisions
PostgreSQL on `5436`; local applications still require an explicit migration command.
Application startup never applies migrations. Serialize releases sharing the database;
existing replicas require backward-compatible schema changes, and rollback does not undo DDL.

`lockSessionForAppend` requires an active transaction, locks the workspace-scoped session,
and allocates the next sequence from existing messages. Append under that same lock;
never hold the transaction over model, Redis, gRPC or browser calls. The partial unique
index admits one running/awaiting-client run per session. `SessionRunsService` admits the
prompt and run atomically before Redis reservation, then persists checkpoints under the
same parent lock. Never upsert a deleted session or run from a callback.

Readiness checks PostgreSQL and Redis. Startup reads applied migration names without
creating tables; a missing or pending migration fails closed. Liveness is dependency-free
after the application has bootstrapped.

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
running/awaiting-client runs with 409; idle deletion cascades runs and messages.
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

Session approvals/continuations/cancellations use `POST /ai/assistant/approval`,
`POST /ai/assistant/continue` and
`POST /ai/assistant/cancel`, with paired `sessionId` and
`runId` in addition to existing fields. Both durable state and Redis must match the
workspace/session/run/initiating user. Redis remains the authority for one-shot tokens,
expected calls, deadline/steps and accounting. Its revision is separate from the database
revision. Stateless requests retain their existing path.

Persist partial output in bounded checkpoints, server-tool outcomes, handoff and validated
browser results, and terminal outcomes. Save the handoff before publishing a continuation
token and the terminal outcome before emitting a successful stream finish. Database/Redis
writes are not atomic: failed persistence stops generation and attempts task invalidation;
failed compensation is logged and falls back to lease reconciliation. Never refund an
uncertain started generation. The original admission deadline is not extended.

Expired active runs reconcile to interrupted on access and in batches of at most 100 on
a 15-second periodic sweep. Each mutation rechecks under the parent lock across replicas.
Reconciliation does not resume model work or restore an editor review.

## Request flow and context

Browser → Traefik JWT middleware → explicit chat/continuation route → LLM → AI SDK SSE response.
`POST /ai/editor/chat` owns in-editor generation; `POST /ai/assistant/chat` starts
browser-memory assistant tasks. Saved-session prompts retain their messages route.
There is no multiplexed `POST /ai` route or `assistantMode` request flag.
Service entry points explicitly prepare new prompts, apply browser results, or
apply approval decisions. Share context, task claiming, checkpoints and cleanup,
not request-body dispatch between those flows.
All exposed assistant server tools require native SDK approval. Shared editor tool
factories remain ungated. Approval decisions accept only the exact retained pending
set and existing single-use task credential; never accept client replacement history.
Approval waiting uses the existing `awaiting-client` state. Approvals handle backend
tools only; mixed approval/browser batches are unsupported and fail closed without
a continuation ticket. Existing browser-only continuations remain separate.
Assistant service entry points enable `moveNote` through trusted live scope
validation. Without an editing target, the model can choose either a move or
opening an editor; both inputs are buffered until the pending batch is validated
and persisted. Reject mixed move/open/approval batches before exposing either
browser call. Once an editing target exists, moves are unavailable and the
existing streamed editor path remains unchanged. Metadata approval can precede
a move or opening an editor in a later segment. Result application uses per-tool handlers in
`assistant-results.ts`. Move outputs are client reports, not mutation proof.
Saved move records are sanitized through the existing allowlist, with validated
completed inputs for model history and no pending-call replay.
Tool permission checks still run at execution.
The shared assistant UI records native Approve/Deny choices locally, then the runner
submits the entire pending set once through `/assistant/approval` on the same Chat.
Waiting keeps Stop active. Saved approval parts are display-only; never hydrate tickets
from history or automatically retry an uncertain approval submission.
There is no web proxy. `GET /ai/health` (alias of `/live`) and
`/ai/health/{live,startup,ready}` remain unauthenticated.

Requests contain `messages`, optional BlockNote `toolDefinitions`, and context supplied as
`workspaceId`, `noteId`, or `X-Workspace-Id`. Conflicting contexts are rejected. `noteId`
is resolved using a user-aware note RPC. Without explicit context, exactly one accessible
workspace is required; zero or multiple workspaces return 400 `workspaceRequired`.
The web assistant sends workspaceId and editors (including previews) send noteId through the shared UI transport; other clients need to send context; do not infer billing from prompt text,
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
Initial requests must end with a user prompt. Workspace assistant requests use
`POST /ai/assistant/chat`. Their tool-result continuations use `action: 'continue'`, a one-shot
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
aligned when changing ports. The image must contain `main.mjs`, `migrate.mjs`,
`instrumentation.mjs`, `telemetry.mjs` and ESM-resolvable production `typeorm`, `pg`,
`kafkajs` and `import-in-the-middle`; Docker build checks these artifacts/dependencies.
`main.mjs` uses `instrumentation.mjs` (which registers synchronous `import-in-the-middle`
hooks) and `telemetry.mjs` preload; `migrate.mjs` stays database-only with no telemetry flags
or preload.
The app uses one guarded SIGINT/SIGTERM handler that closes the app before flushing the SDK
instead of Nest's `enableShutdownHooks`.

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
