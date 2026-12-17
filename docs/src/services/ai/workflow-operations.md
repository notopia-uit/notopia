# Workflow foundation operations

This is an opt-in foundation, **not assistant migration**. Assistant tasks still
use Redis. Do not start Stage 05 Task 2 or drain legacy tasks merely because this
listener is available.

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
