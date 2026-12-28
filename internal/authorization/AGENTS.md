# Authorization Service

Casbin-backed workspace roles and permission checks. gRPC only; no HTTP API.
Entrypoint: `cmd/authorization/`. Contract: `proto/authorization/authorization.proto`.

## Layout

- `app/` — flat, one file per RPC (`createworkspace.go`, `hasworkspacepermission.go`, …),
  each with `_test.go`. No `cmd_`/`q_` prefixes, unlike `internal/note/`.
- `app/casbin.go` — enforcer setup
- `policy/` — embedded `model.conf`, `policy.csv`, `policy_fixtures.csv`; `Seed`, `LoadFixtures`,
  `DetectDrift` (`policy.go`), atomic DB sync (`sync.go`), serve-process guard (`guard.go`)
- `integration/` — PostgreSQL integration tests (`//go:build integration`, testcontainers)
- `infra/` — `db.go` (Casbin postgres adapter), `casbin.go`, `integrationevent.go`
- `controller/grpc/` — RPC handlers; `errs/` → gRPC status in `controller/grpc/err.go`

## Casbin model (`policy/model.conf`)

Request: `sub, dom, obj, act` = user, workspace, object type, action.

```
m = g(r.sub, p.sub, r.dom)   # user has role in this workspace (domain-scoped)
 && g2(r.obj, p.obj)         # object type maps to a policy object class
 && r.act == p.act
```

Two easily confused grouping relations:

- `g` — **user → role, scoped by workspace**. DB-stored membership data.
- `g2` — **concrete object → object class**, static in `policy.csv`:
  `note → workspace_item`, `folder → workspace_item`.

`policy.csv` (`p` lines) holds only role→permission matrix for `owner`/`editor`/`viewer`
over `workspace` and `workspace_item`. Static config, not per-tenant data; change it to change role permissions.

`policy.csv` is source of truth for static matrix (`p` + `g2`). `policy.Seed` syncs it:
adds missing rows, prunes stale rows and duplicates for `p` and `g2` (exact
reconciliation), never touches runtime `g` memberships. `policy_fixtures.csv` holds
dev memberships (`g`), add-only, loaded by `policy.LoadFixtures`; tests reuse it.
Sync runs in ONE transaction (`policy/sync.go`): read `casbin_rule`, delete stale
rows by id, insert missing rows, then re-read and verify the exact result before
commit — any error rolls everything back and is propagated (never route deletes
through the gorm adapter: its batch `RemovePolicies` swallows delete errors).
On PostgreSQL a transaction-scoped advisory lock (`policy/sync.go`, key
`advisoryLockKey`) serializes concurrent seeds across processes and pods. Never
build second enforcer on shared model: it replaces role manager, drops loaded
`g` links.

Service never seeds or loads fixtures. Seeding: `cmd/authorization seed` or
`cmd/authorization seed-atomic` (identical atomic implementation; `seed-atomic`
exists so the chart can detect images that ship it — older images fail startup
with an unknown-command error instead of silently running the legacy seeder).
Both run `internal/authorization/seed` (`policy.Seed`, `just seed-authorization`).
Dev fixtures: `cmd/authorizationfixtures` (`internal/authorizationfixtures`, runs
`policy.LoadFixtures`, `just fixtures-authorization`). Nothing auto-loads in
development. Seeding fails closed while a serve process holds the policy guard:
stop all serve processes before seeding (a running pod would serve a stale
in-memory matrix until restart anyway).

At startup (`internal/authorization/server.go`), the serve process acquires a
session-level EXCLUSIVE advisory guard (`policy/guard.go`, key `GuardLockKey`)
on a dedicated single connection BEFORE reading policy, blocking until any
in-flight seed transaction commits (split-brain serve instances fail closed:
only one serve process per database can hold the guard). It then reloads the
enforcer from the database and `policy.DetectDrift`s once (any `p`/`g2` rule in
`policy.csv` absent from in-memory policy, or any `p`/`g2` rule in memory
absent from `policy.csv`). On drift, verification error, or guard failure the
process exits (fail closed). The guard is verified every 2s (3s timeout):
losing it — database restart, failover, backend termination, network
partition — triggers a hard gRPC stop after detection. A seeder or second serve
process can acquire the lock before detection, leaving a roughly five-second
window of stale permissions. Postgres integration tests for seeding, serialization,
guard exclusion, split-brain exclusion and guard loss live in `integration/` behind the
`integration` build tag and run against an ephemeral testcontainers PostgreSQL
(Docker required): `go test -tags integration ./internal/authorization/integration/...`.

`editor` may `delete` a `workspace_item` but only `read` the `workspace` itself.

Billing permissions on `workspace`: `billing_read` (owner, editor, viewer) and
`billing_manage` (owner only).

## Adding a permission or role

1. Add `p` lines to `policy/policy.csv` (and `g2` line for new object type)
2. Extend enum in `proto/authorization/authorization.proto`, run `nx gen proto`
3. Map enum in `controller/grpc/service.go` and each caller's `svc_authorization.go`
4. `app/model_test.go` and `policy/policy_fixtures.csv` cover matrix — extend them

## Consumers

`internal/note` (`infra/service/authorization.go`) and `apps/document`
(`src/authorization/`) are the only callers, both via gRPC. `integrationevent.go` publishes
role-change and member-removal events; `apps/document` consumes them to drop live
Hocuspocus connections.
