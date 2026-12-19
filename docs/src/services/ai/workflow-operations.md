# Workflow operations

Workflow owns assistant execution; application PostgreSQL owns conversation/run
records, and Redis owns accounting. Runtime and admissions are disabled by default.
Kubernetes integration is outside this work's scope.

## Build and initialize

1. Run `nx run ai:prune --configuration=production`, then build the normal
   `apps/ai/Dockerfile`. This packages transformed calls and `.nestjs/workflow`
   bundles; do not build bundles at application startup.
2. Provision a separate Workflow PostgreSQL database and role.
3. Run application `node migrate.cjs` and World bootstrap separately from the same
   image, with only the database credentials each command requires:

   ```sh
   node node_modules/@workflow/world-postgres/bin/setup.js
   ```

4. Supply `WORKFLOW_POSTGRES_URL` and `WORKFLOW_POSTGRES_ENCRYPTION_KEYS` through
   server-side secrets. Never put credentials or client instances in workflow arguments.

The Compose `ai-workflow` profile provides a development database on localhost:5437.
Do not reuse its development password elsewhere. Serialize migrations and back up
before upgrades. Startup checks the pinned World journal and queue schema;
Graphile still performs its own internal migration check. Use least-privilege roles.

### Encryption keys

All workers and administrative clients need the same JSON key history:

- Unique `id`, UTC `from` cutoff and a cryptographically generated 32-byte base64 `key`.
- A cutoff covering the earliest run; plaintext/null and future-only rings are rejected.
- Distribute a new key to every worker before its cutoff.
- Keep old keys for every retained run and backup; early removal makes data unreadable.

## Private listener and lifecycle

`WorkflowHost` binds **127.0.0.1:8087**, configurable with
`NOTOPIA_AI_WORKFLOW_PORT`. Public AI remains on 8086. Never publish, proxy or
route the private port. Local processes and shared network namespaces are trusted;
restrict host access, exec and port-forward privileges.

The Postgres World does not sign queue deliveries. Private hook tokens are not
user authentication: application owners check identity, initiating user, workspace,
exact pending call, deadline and replay before delivery.

Readiness checks the enabled host/database. Shutdown removes readiness, closes
workers, then the listener and connection. Allow time for active work to settle.
Generation/resume steps disable automatic retries; a forced crash can still leave
uncertain external effects. Owning-service idempotency remains required.

## Controlled cutover and rollback

1. Keep `NOTOPIA_AI_WORKFLOW_ADMISSIONS=false` and stop **all old binaries**.
   Never run mixed admission authorities.
2. Run `node workflow-check.cjs legacy-drain`. This read-only inventory is bounded
   to 10000 keys/runs; larger inventories require an operator-controlled batch strategy.
3. Wait through the old deadline, or explicitly run
   `node workflow-check.cjs legacy-drain --fence`. This cancels old `ai:task:*`
   records with TTL preserved and interrupts legacy application runs. It does not
   delete accounting, refund credits or stop already-executing I/O. Retry a partial
   fence and verify inventory is empty.
4. Apply both migrations, configure keys/private networking, then enable
   `NOTOPIA_AI_WORKFLOW_ENABLED=true` and `NOTOPIA_AI_WORKFLOW_ADMISSIONS=true`.
   Startup rejects active legacy records; paused admissions fail before record/debit.
5. Monitor reconciliation, leases, queue failures and fixed-deadline waits.
   Unknown reservation/start outcomes never authorize another debit or automatic refund.

For rollback, pause admissions but keep workers/reconciliation available to finish
or stop existing runs. Fence Workflow executions and drain cleanup intents before
enabling an old binary or changing schemas. Never revive snapshot tokens or run
both authorities. Schema rollback does not undo execution or external effects.

## Recovery and client behavior

- Admission reserves one credit. Later executing segments acquire capacity without
  another debit and release it before waiting for approval/browser results.
- Binding markers record reservation/start progress; they do not perform billing.
  The reconciler uses bounded rotating batches and never speculatively restarts work.
- Deleted sessions retain minimal cleanup intent until the admission deadline plus
  one day. Do not purge these rows during a racing start. Schema rollback refuses
  active managed runs and retained cleanup.
- Stop persists an application fence before notifying the workflow, which aborts
  and awaits active provider/tool branches. Completed external effects are not undone.
- HTTP disconnect detaches its reader. Status/events are sanitized replacement
  snapshots, not executable streams. The UI uses authorized history polling;
  SDK reconnect is disabled. Reload restores neither a fork nor pending browser work.
  An unavailable browser target expires at the original deadline.

## Retention and backup ownership

| Owner                | Responsibility                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| Platform operator    | Database/network credentials, keys, least privilege, migrations, readiness/queue alerts and capacity |
| Workspace/data owner | Retention duration and deletion obligations                                                          |
| Release operator     | Coordinated application/World backups, protected key history and isolated restore tests              |

Automatic age pruning is off. After backup and explicit approval, configure identical
`WORKFLOW_POSTGRES_DATA_RETENTION_DAYS` / `WORKFLOW_POSTGRES_METADATA_RETENTION_DAYS`
across workers. Metadata deletion also requires old deployments to support deletion
tombstones. Never prune executing/parked runs instead of cancelling them. Record the
operator, window and deleted counts; backups retain data until expiry.

Restore both databases from a coordinated point, retain all required keys, fence
traffic and reconcile before resuming.

## Verification tools

`workflow-check.cjs` is a privileged administrative CLI, not a public endpoint.
Foundation commands check start identity, private waits and persisted output;
`assistant-*` commands accept a local JSON file for controlled verification.

Image tests require **fresh, disposable databases** and ephemeral keys:

- `tests/workflow-image.test.mjs`: migration preflight, private listener and restart.
- `tests/workflow-assistant-image.spec.ts`: actual HTTP application, real stores,
  controlled gRPC/provider servers, detach/resume, Stop and crash behavior.

These tests do not establish live-cluster isolation, backup durability, exactly-once
mutations or cancellation of computation already accepted by an external provider.
