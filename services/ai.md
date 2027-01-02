---
url: /notopia/services/ai.md
---

# AI service

The AI service powers Notopia's workspace assistant and the AI commands inside the note
editor. It runs as the NestJS application `apps/ai` (Nx project `ai`, local port `8086`).
AI uses service digit **6**: HTTP and health share `8086`, and its Redis host port is `6376`.
AI now requires its own PostgreSQL database (local default port `5436`).
Container-internal Redis still listens on its standard `6379`.
It connects a language model to Notopia's authorized note tools. The model provider supplies
text generation; Notopia supplies workspace permissions, note access, editing and usage limits.

For selected classes, see [AI service class diagrams](./domain). For request and editing
sequences, see [AI flows](./flows). For provider credentials and examples, see
[OpenRouter and OpenCode](./model-providers).

## Use cases

| Use case                           | Actor and outcome                                                                                                       | Important boundary                                                                                       |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Ask about workspace notes          | A member asks the workspace assistant to find or summarize notes using authorized tools.                                | Search and indexed reads cover committed content, not necessarily the current editor state.              |
| Generate in the editor             | A member invokes BlockNote AI with the current note context and reviews the proposed document operations.               | Editing requires workspace write access and is performed in the browser, not by the model server.        |
| Edit a note from chat              | A member asks the assistant to open one existing note, generate changes against its live editor state, and review them. | The target is authorized before opening and rechecked on continuation; a task cannot switch targets.     |
| Discover workspaces                | General chat can list the user's accessible workspaces.                                                                 | Other tools remain scoped to the validated request workspace; discovery does not change billing context. |
| Resume or cancel an assistant task | The browser returns the expected client-tool results to continue, or cancels the task between streams.                  | Continuation tokens are one-shot; the deadline and step budget do not reset.                             |
| Operate the service                | An operator applies AI database migrations, configures the provider and persistent Redis, and checks readiness.         | Readiness checks PostgreSQL and Redis, not the model, gRPC dependencies, or editing session.             |

Stateless initial generation requires workspace read access and an available billing
allowance. Sending to a shared saved session additionally requires workspace write access.
The [flows](./flows) describe authorization, accounting, and the handoff to the editor.

For LaTeX in a note, ask BlockNote AI for inline equations (including in table cells)
or standalone equations. To insert one manually, use **Inline Equation** or **Block Equation**
from the editor’s slash menu.

## Architecture

```text
Browser assistant / BlockNote editor
    -> Traefik (Authentik JWT validation)
    -> AI service (validation, permissions, quota, tool loop)
        -> OpenAI-compatible model provider
        -> note + authorization + billing (gRPC)
        -> Meilisearch (committed note content)
        -> Redis (usage, stream leases, continuation state)
        -> AI PostgreSQL (shared sessions and history)
        <- Kafka workspace-deletion events
    <- AI SDK UI-message stream (SSE)

Editing tool -> browser BlockNote editor -> Hocuspocus document session
             -> Accept / Discard -> Commit
```

AI owns the PostgreSQL session, run and message tables; it never joins another service's
database. Authorized session CRUD, paged history and session-message generation are
available. Session generation records prompts, assistant checkpoints and run outcomes;
the reusable saved-session UI is mounted by `apps/web` at
`/workspace/{workspaceId}/assistant` and `/workspace/{workspaceId}/assistant/{sessionId}`.
The base route discovers conversations; the detail route restores shared history.
Reload does not resume a live editor task. Switching or leaving during generation/review
requires resolving Stop and Accept/Discard first; Commit remains separate.
Workspace-deletion events purge local sessions, runs and messages.
Redis is shared state, not an optional cache.
It must be persistent, standalone Redis 6.2+ with `noeviction`; the multi-key
Lua operations do not support Redis Cluster.

| Dependency          | Responsibility                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| Note gRPC           | Resolve note metadata and its workspace using the requesting user                              |
| Authorization gRPC  | Discover workspaces and check current read/write access                                        |
| Billing gRPC        | Resolve the workspace's `ai_credits_monthly` allowance                                         |
| Meilisearch         | Search and read bounded, indexed content from committed notes                                  |
| AI Redis            | Atomically reserve credits, deduplicate prompts, throttle requests and store assistant tasks   |
| AI PostgreSQL       | Own workspace sessions, same-session messages/runs, sequence and single-active-run constraints |
| Kafka/Redpanda      | Deliver workspace-deletion events for idempotent local cleanup                                 |
| Document/Hocuspocus | Authorize and synchronize the browser's live editing session                                   |

### Telemetry

The service initializes OpenTelemetry before loading the application. By default, it enables
gRPC, HTTP, KafkaJS, Pino, PostgreSQL and Node runtime instrumentation. Set
`OTEL_NODE_ENABLED_INSTRUMENTATIONS` before starting the process to override that list, or
`OTEL_SDK_DISABLED=true` to disable the SDK. Configure `OTEL_SERVICE_NAME` and the OTLP
exporter through the deployment environment; the local service name is `ai`.

AI SDK v7 generation tracing is enabled for assistant and editor streams through the same
OpenTelemetry provider. Spans include model, usage and timing metadata; prompt and response
recording is disabled. `OTEL_SDK_DISABLED=true` also disables exporting these spans.
Other telemetry can contain operational metadata, including URLs and database statements.
Restrict collector access and retention accordingly.

### Search, editing and persistence

Server tools include `searchNotes`, `getNote`, `getNoteWorkspace`,
`readIndexedNoteContent` and, for general chat, `listWorkspaces`. They recheck access and
exclude unavailable, trashed or out-of-workspace notes. Search results describe committed
content and can lag behind unsaved editor changes.

The assistant additionally exposes `batchGetNotes`, `batchReadIndexedNotes`,
`readIndexedNoteContentRange`, `findInIndexedNote`, `getWorkspaceContext` and
`getWorkspaceTree`.
These six tools are not added to editor generation. Batch calls accept at most 10
distinct note IDs; content batches split a total 30,000-character budget equally.
Range reads return at most 20,000 UTF-16 code units and a text source version that
subsequent reads can require. Literal search scans at most 1,000,000 UTF-16 code
units and returns at most 20 bounded excerpts. All indexed text remains potentially stale.
Workspace context reports only the server-selected workspace ID and caller capabilities.

`getWorkspaceTree` reads folder/note IDs and names through internal note gRPC,
using the existing authorized tree query and excluding trash. The optional
`rootFolderId` must belong to the active workspace; `depth` is 1–3 (default 2),
counting descendant folder levels below the included root. The result includes
requested depth, `nodeCount`, `nodeLimit: 500` and `truncated`; the root counts
toward that cap. The assistant card labels it **Read workspace tree**.
Trimming preserves ancestors with deterministic folder-first traversal.
The cap applies after retrieval and does not bound database work, internal RPC
payloads or peak memory. Depth-limited results are not complete workspace trees,
even when `truncated` is false. Subtree calls can explore further, but repeating
the same arguments is not pagination and wide subtrees can have unreachable
omitted items. This tool does not move notes or authorize a later mutation.

All ten server tools exposed to workspace assistant tasks require approval before
execution. The backend emits native SDK approval parts and retains the pending calls
under the existing task. The assistant shows each tool's input with Approve/Deny
controls. Choices update the existing Chat locally; after every pending call has a
decision, the runner submits one batch to `/ai/assistant/approval`. There is no extra
Submit button or automatic retry. Stop and the original task deadline remain active
while waiting. Saved approval requests are display-only, with no live controls.
In-editor generation and browser-tool Accept/Discard/Commit remain unchanged.

The workspace assistant can use `openNoteForEditing` to open one existing note beside the
chat. After server authorization, the browser waits for an authenticated, synchronized
document session before supplying live document state and the supported BlockNote
`applyDocumentOperations` tool. Other notes can be references; one task cannot switch its
editing target or edit multiple notes.

Before an editor is opened, the assistant can instead propose
`moveNote({ noteId, destinationFolderId })`. The backend checks current note and
destination scope, buffers the initial move/open inputs, and rejects mixed batches
before publishing either action. The sidebar resolves trusted names/paths and
waits for Confirm or Decline. Confirm makes one existing authenticated single-note
move request, refreshes the tree, and resumes the same task; Decline does not mutate.
Once the task has an editing target, move proposals are unavailable.

Stop, timeout and navigation invalidate pending confirmations. An in-flight
request may still have applied the move: uncertain responses refresh the tree
where possible, report the uncertainty and are never retried automatically.
A successful move remains applied if refresh or assistant continuation fails.
Saved move records are display-only and never restore actionable confirmations.

Suggested changes use a fork of the collaborative Yjs document. **Accept** merges the AI
changes; **Discard** drops them while preserving collaborator changes. **Commit** is a
separate action that creates a revision and makes content available to indexing. Accepting
suggestions alone is not a commit; automatic commits depend on the workspace's plan/settings.

## HTTP contract

The chat endpoints accept AI SDK UI messages, not OpenAI Chat Completions messages. The browser
uses the shared UI transport directly through Traefik; there is no Next.js AI proxy.

| Endpoint                      | Request and purpose                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `POST /ai/editor/chat`        | `messages` with `workspaceId` or `noteId`; in-editor generation                                                                |
| `POST /ai/assistant/chat`     | Same chat fields; start a browser-memory workspace assistant task                                                              |
| `POST /ai/assistant/continue` | `action: 'continue'`, task/token and expected browser-tool results; resume that task                                           |
| `POST /ai/assistant/approval` | Workspace/task/token, paired session/run IDs if saved, and exact `decisions: [{ id, approved }]`; submit server-tool decisions |
| `POST /ai/assistant/cancel`   | `action: 'cancel'`, workspace/task IDs; invalidate the task, returning `204`                                                   |

The old multiplexed `POST /ai` route is removed. Chat requests no longer accept
`assistantMode`; the route selects editor or assistant behavior. UI consumers still
configure the `/ai` base URL; shared transports append the appropriate route.

Initial requests end with a nonempty user prompt and a unique message ID. Workspace context
may also come from `X-Workspace-Id`; conflicting contexts are rejected. If no context is
supplied, the user must have exactly one accessible workspace.

Assistant continuations use one-shot Redis tokens bound to the task owner, workspace and
expected calls. The server retains the authoritative transcript; clients cannot replace
history on continuation. Continuations retain the original timeout and cumulative step budget.

`data-assistant-approval` supplies the task ticket and native `approvalIds` after
pending messages are saved. Approval submission accepts no messages, tool inputs,
outputs or editor snapshots. It consumes the ticket once, validates the complete
pending set, and lets the SDK execute approved tools or record denials. Current
permissions are checked again; duplicate or expired tickets cannot resume work.
The assistant displays each requested tool and its input, with Approve all and Deny all
actions for the current batch. Later approval requests require a separate decision.
Both approval and browser waits use the existing `awaiting-client` run status.
Approvals handle backend tools only and do not expose browser tools when resuming.
Mixed approval/browser batches fail closed without a continuation ticket.
The existing browser-only continuation flow remains separate.

Traefik validates the user's JWT and injects `x-forwarded-id`. The service trusts that
gateway header, so public requests must go through Traefik. A model-provider API key is
outbound authentication to the model, not a Notopia user credential.

### Shared session CRUD

The implemented JSON endpoints are:

| Endpoint                                                         | Required workspace item capability |
| ---------------------------------------------------------------- | ---------------------------------- |
| `GET /ai/workspaces/{workspaceId}/sessions`                      | Read                               |
| `POST /ai/workspaces/{workspaceId}/sessions`                     | Write                              |
| `GET /ai/workspaces/{workspaceId}/sessions/{sessionId}`          | Read                               |
| `PATCH /ai/workspaces/{workspaceId}/sessions/{sessionId}`        | Write                              |
| `DELETE /ai/workspaces/{workspaceId}/sessions/{sessionId}`       | Delete                             |
| `GET /ai/workspaces/{workspaceId}/sessions/{sessionId}/messages` | Read                               |

These conversations are shared, not private to their creator. Every operation rechecks
current capabilities; paths bind session lookups to the authorized workspace.
Creation derives the author from the gateway user and accepts only an optional title.
Rename accepts a title and current version; conflicting updates return 409. Titles are
trimmed, nonempty and at most 200 characters. The default is `New conversation`.
The first admitted prompt derives a title without another model call.

Lists accept `limit` (1–100, default 20) and an opaque resource-bound `cursor`.
Sessions sort by latest activity and ID descending. Concurrent activity can reorder that
list, so clients should deduplicate and refresh it. History starts with the newest
messages, returns each page in ascending sequence order, and supplies a cursor for older
messages. History must be rendered without replaying editing tools.

Deletion returns 204 and removes local messages/runs. A running or awaiting-client run
instead returns 409 with safe active-run metadata. Delete permission grants neither
cancellation nor takeover. Workspace-deletion events perform unconditional, idempotent
cleanup, including active runs. Checkpoints must find and lock the existing
session instead of recreating deleted rows.

### Durable session generation

`POST /ai/workspaces/{workspaceId}/sessions/{sessionId}/messages` requires write access
and streams the existing AI UI-message protocol. Its body contains one new user `message`
(`id`, `role: 'user'`, text/attached-note `parts`), with optional `noteId` and supported
`toolDefinitions`. Client history, assistant output and authorship fields are rejected.
The JSON body limit is 512,000 UTF-8 bytes.

Admission saves the prompt and run in one short transaction before reserving credits.
Concurrent active runs and duplicate message IDs return 409. Rejections before admission
do not create history; admitted prompts retain an outcome even when subsequent setup fails.
The model receives validated saved history bounded to 100 messages and 256,000 serialized
bytes, independently of the full paged history.

Approval/continue/cancel requests use the dedicated assistant routes above. For session tasks, send both `sessionId`
and `runId` alongside the existing workspace/task fields; continuation also requires the
one-shot token and expected results. Only the initiating user with current write access
may continue or cancel. Other members may read the shared history, not take over execution.
The transient `data-assistant-task` event supplies the session/run binding.
Stateless BlockNote and legacy assistant requests keep their existing behavior.

Assistant checkpoints retain partial text, completed server-tool outcomes, browser
handoff/results and terminal status. A handoff is saved before exposing its continuation
token, and successful completion is saved before emitting the stream finish. A completed
editing tool is not proof that its suggestions were accepted or committed.
Transient tokens, credentials and live editor snapshots are excluded from persisted parts.
Saved pending tools remain render-only and are omitted from new model context; saved edit
operations are not replayed into a fresh editor.

Redis still owns execution tokens, accounting and the original deadline/step budget.
PostgreSQL owns durable history; there is no distributed transaction between them.
Persistence failure stops the stream and attempts task invalidation. Failed cleanup is
logged, with the original lease bounding an abandoned run. Revision checks reject stale
callbacks. Expired runs become interrupted on access or through a bounded, 15-second
periodic sweep; reconciliation never resumes generation or editor review automatically.

For the implementation walkthrough, start with the explicit handlers in
`apps/ai/src/ai/ai.controller.ts` and `apps/ai/src/ai/ai.service.ts`.
The service's new-prompt, browser-continuation and approval entry points explicitly
prepare their respective tasks before calling `streamPreparedAssistantTask`.
That final helper connects streaming to the save, handoff
and finish callbacks. `createRunCheckpointWriter` keeps saves in order. The request-local
`AssistantExecution` object tracks acquired resources so setup failures still clean up
correctly, including failures partway through preparation.

## Credits and limits

Billing owns the subscription. AI reads its allowance when admitting an initial generation;
continuations of that assistant task do not fetch billing again or debit another monthly credit.

* One started generation/task costs one Notopia credit, including its tool steps and continuations.
* Usage resets at the start of each UTC calendar month, independently of subscription renewal.
* Cancellation or failure before generation starts can refund the reservation. After start,
  cancellation, provider failure and timeout retain the charge.
* Zero allowance prevents generation; `-1` means unlimited. Default plans currently give
  Free no AI credits and Plus/Pro an allowance, but runtime enforcement uses billing's values.
* OpenRouter/OpenCode charges and Notopia credits are separate. A free provider model does
  not remove Notopia's workspace allowance check.

| Environment variable             | Default  | Meaning                                     |
| -------------------------------- | -------- | ------------------------------------------- |
| `NOTOPIA_AI_REQUESTS_PER_MINUTE` | `20`     | Per-user request rate limit                 |
| `NOTOPIA_AI_CONCURRENT_STREAMS`  | `2`      | Per-user active stream limit                |
| `NOTOPIA_AI_TIMEOUT_MS`          | `120000` | Bounded request/task lifetime               |
| `NOTOPIA_AI_MAX_STEPS`           | `10`     | Model-step budget, cumulative across a task |

## Local setup

For the Kubernetes integration and its database, Redis, credential, streaming,
and edge-security prerequisites, see the
[homelab operator runbook](https://github.com/notopia-uit/notopia/blob/main/deploy/k8s/clusters/homelab/README.md).

Run commands from the repository root. Follow the project's normal local infrastructure,
Authentik and database setup first. Compose runs infrastructure; Nx runs application services.

```sh
docker compose -f deploy/compose/compose.yaml up -d
```

This includes AI PostgreSQL on `127.0.0.1:5436` and `ai_redis` on `127.0.0.1:6376`,
matching `apps/ai/.env`. Separate named volumes retain database history and Redis accounting
across container recreation. To start just these dependencies:

```sh
docker compose -f deploy/compose/compose.yaml up -d --wait ai_postgresql ai_redis
```

Choose a [model provider](./model-providers) and put overrides in `apps/ai/.env.local`.
Nx loads the project environment files. Restart AI after changing them. The checked-in
`apps/ai/.env` also defines local dependencies.

Set `NOTOPIA_AI_DB_PASSWORD` in `apps/ai/.env.local` to match Compose's
`AI_POSTGRESQL_PASSWORD` (local development default `notopiauit`, not a production credential).
The checked-in connection defaults are host `127.0.0.1`, port `5436`, user/database `ai`;
override `NOTOPIA_AI_DB_{HOST,PORT,USER,NAME}` there as needed, matching any
`AI_POSTGRESQL_{PORT,USER,DB}` Compose overrides.

Apply migrations explicitly before starting AI:

```sh
nx run ai:db:migrate
nx run ai:db:status
```

`db:revert`, `db:generate`, and `db:create` follow the document service's commands.
For generate/create, pass a path such as
`nx run ai:db:generate -- database/migrations/DescribeChange`; register the generated class
in `apps/ai/database/migrations/index.ts`. There is no schema-sync command or automatic
startup migration. `nx build ai` emits `apps/ai/dist/migrate.mjs` independently of the
application; operators may run it with `node apps/ai/dist/migrate.mjs` and the five database
variables exported. That runner needs neither model credentials nor Redis.

The application also requires Kafka/Redpanda for workspace cleanup. Configure
`NOTOPIA_AI_KAFKA_BROKERS` (comma-separated, local `127.0.0.1:19092`).
Client ID defaults to `ai`; the stable `NOTOPIA_AI_KAFKA_GROUP_ID` defaults to
`ai-workspace-cleanup`. Replicas sharing the AI database must share that group.
The consumer starts before HTTP listening and reads retained deletion events when its
group has no committed offset. Cleanup failure propagates for retry.

| Variable                                     | Local value                            |
| -------------------------------------------- | -------------------------------------- |
| `NOTOPIA_AI_SERVICES_NOTE_GRPC_URL`          | `127.0.0.1:18081`                      |
| `NOTOPIA_AI_SERVICES_AUTHORIZATION_GRPC_URL` | `127.0.0.1:18089`                      |
| `NOTOPIA_AI_SERVICES_BILLING_GRPC_URL`       | `127.0.0.1:18084`                      |
| `NOTOPIA_AI_MEILI_HOST`                      | `http://meilisearch.notopia.localhost` |
| `NOTOPIA_AI_MEILI_API_KEY`                   | Local Meilisearch development key      |
| `NOTOPIA_AI_REDIS_URL`                       | `redis://127.0.0.1:6376`               |
| `NOTOPIA_AI_KAFKA_BROKERS`                   | `127.0.0.1:19092`                      |

Use a workspace with a billing allowance. On a prepared development database,
`just fixtures-billing` creates a fake Pro lifetime subscription for workspace
`00000000-0000-4000-8000-000000000110`. It requires billing migrations and seeded prices
(`just seed-billing`), which in turn require the billing service's Stripe sandbox configuration.
The note and authorization fixtures must also give your user access to that workspace.
Fake billing provider IDs support entitlement testing, not real checkout or refunds.

```sh
nx run-many -t run -p note,authorization,billing,document,search-worker,ai --parallel=6
```

In another terminal:

```sh
nx dev web
```

Open `http://web.notopia.localhost`, sign in and open the workspace assistant. Ask it to find
and summarize a note, then ask it to edit that note. Check the opened target, review the
suggestions, Accept or Discard, and Commit accepted changes. Test the editor's inline AI too.

### Health and troubleshooting

```sh
curl -f http://api.notopia.localhost/ai/health/ready
```

For failed or empty editor edits, see [BlockNote AI troubleshooting](./editor-troubleshooting).

`/ai/health/live` (also `/ai/health`) is dependency-independent after bootstrap.
`/ai/health/startup` checks applied migration names without writing schema, and fails with
503 for a missing migration table, pending migrations, or a database error.
`/ai/health/ready` checks PostgreSQL and Redis; either dependency failing returns 503.
Readiness does not prove that model credentials, other gRPC services or browser document
editing work. Initial database or Kafka connection failure can prevent HTTP bootstrap.
Readiness does not currently check ongoing Kafka connectivity.

| Symptom                                         | Check                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| `402 planLimitExceeded` or `aiCreditsExhausted` | Workspace billing allowance and remaining Notopia credits           |
| `429`                                           | Per-user rate/concurrency limits; honor `Retry-After`               |
| `503 aiUsageUnavailable`                        | Redis address, connectivity and persistence configuration           |
| `503 billingServiceUnavailable`                 | Billing gRPC and valid plan allowance data                          |
| Provider authentication/model error             | Provider base URL, key, model ID and account access                 |
| Text works but note tools fail                  | Model support for streamed tool calls and structured tool input     |
| Note opens but editing fails                    | Document logs, WebSocket authentication, schema and synchronization |
| Search shows old content                        | Commit the note and check search-worker indexing                    |

Before streaming, failures are JSON errors. After streaming starts, failures appear as safe
AI SDK stream error parts; HTTP `200` alone does not prove a generation succeeded.
Standard chat enriches exhausted-credit errors as `planLimitExceeded`, including upgrade
details when available; assistant-mode admission currently returns `aiCreditsExhausted`.
Repeated prompt IDs return `409 duplicateAiRequest`; send a new user message ID to retry.

## Deployment, privacy and recovery

The AI Helm chart runs one `pre-install,pre-upgrade` migration Job before updating
application resources. PostgreSQL and its credentials must already exist. This is not
an init container per replica, and application pods never synchronize or migrate schema.
The homelab references the CNPG-generated `cnpg-ai-app` Secret and the existing Redpanda
broker; it does not copy a database password into the AI application Secret.

Build/prune AI before building its container. Docker checks that `main.mjs`, `telemetry.mjs`, and `migrate.mjs` are present and that production `typeorm`, `pg` and
`kafkajs` resolve. The application starts with the telemetry preload, which registers synchronous instrumentation hooks.
The compiled migration runner uses only database configuration. Validate the actual image
against a disposable database at the configured non-root UID before rollout: artifact and
chart checks alone cannot establish runtime connectivity or migrations.
Serialize releases against the database and use backward-compatible expand/contract
migrations while old replicas may still be running. Helm rollback does not revert schema.
Inspect a failed migration Job before retrying; never enable schema synchronization to
bypass a failure.

Conversations are visible to workspace readers and may contain sensitive note excerpts,
tool results and partial responses. Apply database/backup access controls and encryption,
set a backup-expiry policy, monitor storage growth, and agree on retention with workspace
owners. There is no age-based history cleanup. Session deletion cascades local messages
and runs; the workspace-deletion consumer purges all of that workspace's sessions,
including active runs. Retained backups do not immediately forget deleted data.

Back up PostgreSQL and persistent Redis and test a coordinated restore before release.
Drain generation before recovery; reconcile/fence restored active runs and expire stale
execution tokens before reopening traffic. Do not restore Redis execution state over an
unrelated database snapshot or silently reset billing counters. Generation, continuation
and editor review do not resume automatically after restart, reload or restore.
Interrupted outcomes retain saved partial history. Accept/Discard remains a browser review
action and Commit remains separate; neither is inferred from saved tool completion.

Readiness drains traffic when PostgreSQL or Redis fails; independent liveness avoids
restart loops after bootstrap. Monitor Kafka consumer lag and cleanup failures separately,
because ongoing Kafka health is not included in readiness. Verify real SSE delivery and
request/idle timeouts through every gateway, not just direct application access.

## Development checks

```sh
nx test ai
nx typecheck ai
nx lint ai --fix
nx build ai
```

Real Redis tests require a separate disposable Redis, not the instance holding manual-test
credits. Without the variable below, those integration cases are skipped:

```sh
AI_TEST_REDIS_URL=redis://127.0.0.1:16385 nx test ai --skip-nx-cache
```

For real database tests, set `AI_TEST_POSTGRES_URL` to a disposable PostgreSQL server
login with `CREATEDB` and run `nx test ai --skip-nx-cache`. Each database suite creates a
random `ai_test_*` database. Tests cover migration up/down/up, metadata agreement,
constraints, shared history, cursor paging, rename/admission races, local cascades,
checkpoint fencing and lease expiry. They drop only their generated databases after closing
connections. With both test URLs, an additional controlled-model case exercises durable
browser handoff and continuation against PostgreSQL and Redis. Do not use production.
Without the required URLs, the corresponding
integration tests are skipped; unit tests cannot establish database atomicity.

The always-runnable generation tests inject failures at history loading, credit/task
setup, partial persistence, handoff, Redis suspension and terminal persistence. They also
cover disconnect, expiry, completed server tools, safe transcripts and unresolved history.
These establish orchestration behavior with controlled dependencies, not real database or
cross-store race guarantees.

Implementation guidance lives in `apps/ai/AGENTS.md` and `apps/ai/HOW_TO_ADD_TOOLS.md`.
The internal walkthrough `docs/ai/ASSISTANT_NOTE_EDITING.md` covers the continuation protocol,
shared browser runner and deterministic collaborative-editor fixture in more detail.
