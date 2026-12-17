# Workflow foundation operations

This is an opt-in foundation, **not assistant migration**. Assistant tasks still
use Redis. Internal binding/reconciliation adapters are implemented, but no
assistant admission has been switched to them. Do not drain legacy tasks merely
because this listener is available.

## Build and start

Use the pinned workspace dependencies. `nx run ai:prune --configuration=production`
builds the CommonJS application and verification CLI, transforms `.workflow.ts`
call sites with the matching SWC plugin, and includes the generated
`dist/.nestjs/workflow` bundles before normal Nx deployment pruning.
Build the normal Dockerfile from this output. Do not install development
dependencies or build bundles at application startup.

Create a separate Workflow PostgreSQL database and role. Run exactly one
controlled migration job from the same image before starting workers:

```sh
node node_modules/@workflow/world-postgres/bin/setup.js
```

Provide `WORKFLOW_POSTGRES_URL` server-side. Application `migrate.cjs` remains a
separate migration entrypoint for conversation storage. Neither entrypoint starts
the application or model clients. Serialize upgrades, back up first, and do not
automatically downgrade either schema during rollback.
Worker startup verifies every entry in the pinned World's migration journal and
requires the queue schema before opening the listener. The pinned Graphile worker
still invokes its own migration check; bootstrap the same image first and use
least-privilege worker credentials. This is not an implementation that removes
Graphile's internal migration routine. Give the migration command only its
required database configuration, not unrelated provider or encryption credentials.

Set `NOTOPIA_AI_WORKFLOW_ENABLED=true` and provide
`WORKFLOW_POSTGRES_ENCRYPTION_KEYS` through a local ignored env file or deployment
Secret. Use a JSON key list supported by the pinned World, with a cutoff before
the earliest run, for example `id`, `from: "1970-01-01T00:00:00Z"` and a
cryptographically generated 32-byte base64 `key`. Never serialize credentials,
service clients, Nest providers or encryption keys into workflow arguments.
All workers and administrative clients must use the same key history.
Keys must have unique IDs, UTC cutoffs and 32-byte base64 values. Plaintext/null
windows and key rings covering only future runs are rejected before connection.

The Compose `ai-workflow` profile supplies a separate localhost:5437 database.
Its development password must not be used outside local development. The runtime
is disabled by default. Kubernetes integration was undone at the user's request
on 2026-12-17 and is outside this work's scope: there is no retained Workflow chart
option or migration Job. Use the explicit CLI bootstrap for local setup.

## Network and lifecycle boundary

`WorkflowHost` starts a second Nest listener **only on 127.0.0.1:8087** (override
the port with `NOTOPIA_AI_WORKFLOW_PORT`). World deliveries use this local URL.
No callback controller is registered on public AI port 8086. Existing Traefik
routing targets only the public listener. Do not add a
published port, sidecar proxy or public webhook route. Containers sharing the
network namespace and local host processes are trusted; restrict pod exec,
port-forward and host access accordingly.

This boundary is required because the reference Postgres World does not sign
queue deliveries. A private hook token is not user authentication. Future
application approvals must still pass initiating-user, workspace, exact-call,
deadline and replay checks before server-side hook resumption.

Startup checks storage before opening workers. Readiness includes the enabled
host and its database. Shutdown first removes readiness and closes World workers,
then closes the private listener and database connection. Set a deployment grace
period covering active work. Forced termination can repeat an interrupted step;
external mutation idempotency remains an owning-service responsibility.

The administrative `node workflow-check.cjs` CLI starts, resumes, inspects and
reads the harmless foundation workflow. It has no public HTTP counterpart.
Its `start <id>` uses the same atomic SDK start identity adapter as future
application bindings; repeated checks with that ID resolve the original run.
`lookup <id>` reads that binding from World without starting another run.
It is not a product tool or a generic end-user resume API.
The disposable image test requires a fresh empty database and an unused private
listener port. It rejects an unmigrated schema, bootstraps explicitly, then tests
restart/resume under a non-root, read-only worker:

```sh
AI_WORKFLOW_IMAGE=notopia-ai-foundation:local \
AI_WORKFLOW_POSTGRES_URL='<disposable database URL>' \
node --test apps/ai/tests/workflow-image.test.mjs
```

Never point it at application or production storage: it writes a proof run and
uses an ephemeral encryption key removed after the test. It refuses an initialized
World/queue schema before starting any worker; that safeguard does not authorize
using shared storage.

## Ownership, retention and recovery

Application migration `WorkflowRunBinding1797465600000` is separate from World
bootstrap. It adds private binding phases/pending references and the minimal
`ai_workflow_cleanup` table. The enabled background reconciler checks bounded,
rotating batches; unconfirmed reservations/start outcomes do not cause another
credit debit, model start or automatic refund. Existing legacy runs retain their
original expiry handling.

The binding API names describe database markers: `markWorkflowManaged()` selects
the Workflow-managed path, `markReservationStarted()` records an accounting
attempt, and `markReservationConfirmed()` records confirmed success. The latter
two do not reserve credits themselves; the future admission caller performs the
accounting operation between them, then calls `ensureStarted()`.

Deleted sessions/workspaces retain cleanup intent through the admission deadline
plus one day, matching the SDK start-identity retention. These rows contain only
application/runtime IDs and deadline, not note contents or public credentials.
Do not purge them during a racing start. A rollback refuses active managed runs
and retained cleanup intent; fence/drain, reconcile and back up first.

The internal durable assistant waits for its committed binding and calls the live
execution fence before effects. Binding does not replace live authorization or
owning-service idempotency, and SDK cancellation does not prove an already-running
provider or external mutation has settled.

### Internal durable assistant (not admission cutover)

The workflow owns one fixed deadline and cumulative model-step budget. Server-side
step factories build clients and resolve secrets; workflow arguments contain
neither Nest providers nor credentials. Initial admission records/reserves one
credit. Subsequent executing segments acquire capacity without another debit,
and release it before a private approval/browser wait.

Existing approval, client-result and Stop owners recognize only already-managed
application runs. They preserve live write access, initiator and exact-call
checks before private delivery. Context snapshots, hook tokens, consumed approval
decisions and segment cursors are private World streams. Public continuation
responses tail only the new segment; this does not add a replay/reconnect route.
Disconnect detaches that reader, not the workflow. The UI/admission policy is
unchanged until the separately authorized attachment/cutover tasks.

Cancellation checkpoints the application fence before hook notification. The
workflow aborts and awaits active provider/tool branches, then closes its output;
the cleanup reconciler uses that cooperative stop path for assistant executions.
Failed/cancelled runtime state does not roll back a completed external effect.
Generation/resume steps disable automatic retries; owning-service idempotency
is still required before introducing mutations.

`workflow-check.cjs assistant-*` commands take a local JSON input file for
privileged verification. They are not end-user handlers and must not be wrapped
in an unauthenticated HTTP route. The opt-in
`tests/workflow-assistant-image.spec.ts` refuses nonempty application/World
databases, uses ephemeral encryption keys, and exercises controlled gRPC/provider
servers with real stores. Its provider HTTP abort is not proof that a production
model provider cancels accepted remote computation. Public admission remains Redis;
Kubernetes integration remains out of scope.

- **Platform operator:** owns database/network credentials, encryption key
  rotation, least-privilege administrative access, migration scheduling,
  readiness/queue-lag alerts and database capacity.
- **Workspace/data owner:** approves retention duration and deletion obligations.
  Until a duration and pruning job are explicitly configured, there is **no
  automatic age-based deletion**. Do not treat foundation availability as a
  production data-retention approval.
- **Release operator:** takes a consistent database backup and separately protects
  every encryption root key needed by that backup. Test restoration in an isolated
  network before rollout. Restore Workflow and application records from a
  coordinated recovery point; fence traffic and reconcile bindings before resume.
- After backup and explicit approval, the pinned World can sweep finished-run
  payloads with `WORKFLOW_POSTGRES_DATA_RETENTION_DAYS`, or metadata with
  `WORKFLOW_POSTGRES_METADATA_RETENTION_DAYS`. Both are unset/off here. Configure
  identical values across workers; metadata deletion also requires every old
  deployment to support the retained deletion tombstones. Never delete parked or
  executing runs as a substitute for cancellation. Record operator, time,
  retention window and deleted counts. Backups retain deleted data until expiry.
- Keep old keys for every retained run and backup. Add future cutoffs only after
  all workers have loaded the key. Removing a key early makes historical data
  unreadable.

Build and disposable-container tests do not establish
live-cluster network isolation, backup durability or exactly-once mutation
execution. Those remain explicit rollout checks.
