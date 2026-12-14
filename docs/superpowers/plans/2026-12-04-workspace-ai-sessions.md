# Shared Workspace AI Sessions Implementation Plan

Status: Task 1 completed. Tasks 2–4 are authorized and implemented, but their
real-PostgreSQL/Redis evidence gates are blocked by unavailable test infrastructure.
Task 5 is implemented and verified against deterministic UI/editor fixtures.
Task 6 is implemented and verified with route helpers, deterministic browser fixtures and
a web production build. Task 7 is authorized and implemented; source/manifest checks pass,
but container rollout and the real PostgreSQL/Redis integration gates remain blocked by
unavailable infrastructure. No deployment, migration of an existing database, credential
provisioning or release-state change has been performed during Task 7.

**Goal:** durable, shared workspace assistant conversations with safe concurrent
generation and no replay of restored editing tools.

**Design:** [approved direction and detailed design](../specs/2026-12-04-workspace-ai-sessions-design.md).

**Stack:** existing NestJS, PostgreSQL/TypeORM, Redis, AI SDK v6, React/Next.js,
generated OpenAPI clients, shadcn/AI Elements, Vitest, Nx.

## Constraints and execution gates

- Preserve unrelated user changes, including the existing `docs/AGENTS.md` change.
- Inspect current nested guidance before editing each area.
- Do not migrate/synchronize a database, install new testing dependencies, deploy,
  or commit changes without applicable authorization.
- Use catalog dependencies; mirror document patterns without extracting a generic
  database framework or copying unrelated document features.
- Keep ordinary BlockNote AI requests, authorization, billing, deadlines,
  continuation ownership, Accept/Discard, and Commit semantics intact.
- Do not introduce delegated agents solely because older plans used them.
- Stop at a blocked evidence gate and report its limitation instead of marking it
  passed. Do not use production databases or Redis for tests.

## Task 1 — Lock down contracts and permission cases

**Files:** new `api/ai/`; API pipeline configuration in `api/`; generated AI server
package and `packages/api-gen`; applicable API-web registration.

- [x] Inspect document surface generation, normalized common errors, and the
      current SSE transport before defining operation IDs.
- [x] Define session/message/run summaries, cursor pages, author IDs, title/version
      mutation, active-run conflict, safe interrupted outcomes, and input size limits.
- [x] Specify the new-message SSE route and session-bound continuation/cancellation
      variants, preserving stateless `POST /ai`.
- [x] Map read/write/delete to existing authorization item capabilities; no new
      role-name checks or proto changes unless an actual missing capability is found.
- [x] Register bundling/join/server generation and Scalar dependencies.
- [x] Run `nx gen api`, `nx lint api`, and inspect generated signatures/client
      output. Never hand-edit generated output.

**Gate:** contract expresses attribution, active-run conflicts, and untrusted
history rejection without exposing tokens.

**Evidence:** `nx gen api` and `nx lint api` pass. Both generated TypeScript
packages pass `tsc --noEmit`. Generated CRUD signatures and SSE client output
were inspected. An ad hoc JSON Schema check passed 17 request-validation cases
and verified the SSE response media type; UUID formats and runtime authorization
were excluded. Permission cases and runtime validation requirements are recorded
in `api/ai/README.md`; runtime enforcement is not implemented by this task.
The installed client generator fails when producing SSE mutation hooks, so a
narrow operation-classification hook excludes only the two SSE operations from
React Query generation. Stream types/SDK methods remain generated; the existing
specialized AI SDK transport remains required. Named message-part schemas avoid
the NestJS generator's broken imports for nested inline `oneOf` models.

## Task 2 — Add AI database and migrations

**Reference:** `apps/document/src/database/`, `apps/document/database/`,
`apps/document/package.json`, `apps/document/rspack.config.ts`.

**Files:** new `apps/ai/src/database/`, `apps/ai/database/`; AI config/environment
validation, module, package scripts/catalog deps, database build configuration,
compiled migration runner, and health checks.

- [x] Add PostgreSQL/TypeORM setup with explicit entities, `synchronize: false`,
      explicit migrations, and separate migration execution.
- [x] Implement the three tables, indexes, bounded fields, FK deletion, message
      uniqueness, and partial unique active-run constraint from the design.
- [x] Define same-session message/run association and transactional sequence
      allocation; do not depend on timestamp ordering.
- [x] Add Nx-exposed migrate/revert/status/generate/create commands using document
      conventions; do not run schema sync against an existing developer database.
- [ ] Test initial migration against an isolated empty database, inspect constraints,
      revert it, and apply again.
- [ ] Test two parallel admissions across independent database connections: one
      succeeds, one conflicts; no duplicate sequence/message rows.
- [x] Build AI and verify the compiled migration artifact can load its datasource,
      entities, and migrations independently of the service.

**Gate:** actual PostgreSQL proves constraints/races; mocked repositories are not
accepted as evidence for database atomicity.

**Implementation:** AI-owned PostgreSQL configuration, explicit entities and initial
migration, CLI scripts, separate `migrate.cjs`, Redis/PostgreSQL readiness, and a read-only
applied-migration startup probe are in place. `ai_messages.runId` is non-null (stronger
than the original optional field), matching the generated history contract: accepted
messages must belong to a run in the same session. Transactional sequence allocation
locks the workspace-scoped session. Runtime CRUD is covered by Task 3 below; generation
integration remains later work. Deployment does not yet provision the AI database or invoke
its runner.

**Evidence and blocker:** AI build, application typecheck, lint and unit tests passed
during Task 2 verification: 75 tests passed and 23 were skipped (five PostgreSQL cases
and 18 Redis cases). The compiled runner and Nx CLI status command loaded the
datasource/entities/migrations and reached an intentionally closed local port, returning
a nonzero connection error without requiring model/Redis credentials. This is a
load/failure smoke, not successful migration evidence.

Five real-PostgreSQL cases are added for migration up/down/up, entity/schema agreement,
independent-connection admission/sequence races, invariants and local cascades, but were
skipped without `AI_TEST_POSTGRES_URL`. At verification time the Docker client could not
reach its daemon, and no local server binaries were found. No existing developer database
was migrated or synchronized. Resume this gate with a disposable PostgreSQL server login
with `CREATEDB`; the suite creates and removes only its own random `ai_test_*` database.

## Task 3 — Implement authorized session CRUD and lifecycle

**Files:** new `apps/ai/src/sessions/` controller/service/entities/tests; AI app
module, authorization adapter; workspace-deletion consumer/configuration.

- [x] Implement generated CRUD handlers, cursor pagination, bounded deterministic
      title, optimistic rename, and hard deletion.
- [x] Authorize every operation; scope every lookup by path workspace and session.
      Derive authorship from gateway user identity.
- [x] Return safe active-run metadata and reject deletion of a live run with 409.
- [x] Consume existing generated workspace-deleted payload with idempotent cleanup;
      prevent late task checkpoints from recreating purged sessions.
- [ ] Test reader/writer/deleter permissions, lost membership, authorization outage,
      unknown/cross-workspace IDs, stale rename, stable pagination, and cascade cleanup.
- [ ] Test workspace-deletion delivery racing a checkpoint and continuation.

**Gate:** two users with workspace access see the same history; a different
workspace cannot read or mutate it. Delete does not grant cancellation takeover.

**Implementation:** the controller implements the generated CRUD interface, with
runtime input validation, gateway-derived creation authorship, current read/write/delete
capabilities, workspace-scoped lookups, optimistic rename under a row lock, safe active-run
metadata and idle-session hard deletion. Creation uses the bounded deterministic default
`New conversation`; first-prompt title derivation remains Task 4.
Session paging preserves PostgreSQL microsecond timestamps and ID tie-breaking; history
selects descending sequences and returns each page chronologically. A stable-group Kafka
consumer handles the generated workspace-deleted payload and purges local cascades.
Late checkpoints must require an existing locked session and never upsert it.

**Evidence and remaining gates:** AI application typecheck, build and lint pass
(six existing deprecation warnings). HTTP/unit tests cover input/cursor validation,
gateway identity, capability separation, lost membership, fail-closed authorization outage,
cross-workspace IDs, stale versions, safe run metadata, active-run deletion conflicts and
consumer invocation/retry propagation. The full AI suite passes 89 tests with 28 skipped:
ten PostgreSQL cases (five from Task 2 and five from Task 3) and 18 existing Redis cases.

The new PostgreSQL suite covers two users sharing history, workspace isolation, exact
cursor paging, concurrent renames, active-run deletion refusal, cascades, repeated workspace
deletion, and cleanup racing a database checkpoint on an independent connection.
It was not run because `AI_TEST_POSTGRES_URL` is absent and Docker remains unavailable.
These checks remain unchecked until that evidence exists; HTTP mocks do not prove SQL
behavior. Kafka broker delivery was not exercised; consumer tests call the handler directly.
The late-browser-result test covers database fencing only: actual Redis continuation
binding and its deletion race require Task 4 and remain pending. No durable generation,
session-message SSE handler, continuation integration or UI work was started.

**Review cleanup:** authenticated controller requests now have one type derived from
the generated interface rather than repeated casts. Create/rename validation occurs at
the HTTP boundary and the service accepts generated request models. Capability constants
are checked against the authorization response, path validation is named
`validateSessionIds`, and mutation lookups use explicit `{ forUpdate: true }` options.
Typecheck, lint and the full suite pass after cleanup: 90 passed and 28 skipped.
The PostgreSQL, Redis and live-broker evidence limitations above remain unchanged.

## Task 4 — Integrate durable generation with existing Redis tasks

**Files:** `apps/ai/src/ai/{ai.controller,ai.service,chat-request.dto,assistant-stream,assistant-task.types}.ts`,
`apps/ai/src/usage/assistant-task.*`, and new session run/transcript persistence.
Recheck current tests under `apps/ai/tests/` before adding cases.

- [x] Introduce durable session/run binding to existing Redis task ownership.
- [x] Admit a prompt and run atomically, load authoritative history, validate
      persisted tools/custom parts, and derive bounded model context.
- [x] Reject client history replacement, author spoofing, and a concurrent prompt;
      continue/cancel must match workspace/session/run/initiating user.
- [x] Preserve one accepted-generation debit, original deadline/step budget,
      duplicate-ID conflict, and existing pre-start refund rules.
- [x] Add persistence callbacks/checkpoints for partial output, completed server
      tools, browser handoff/results, errors, cancellation, and terminal outcomes.
- [x] Keep persisted parts sanitized and avoid live-document snapshot retention.
      Do not depend only on a successful stream `onFinish` callback for durability.
- [x] Implement revision/fencing checks and expired-run reconciliation on access
      plus bounded multi-replica-safe periodic cleanup.
- [ ] Inject failures between database admission, Redis reservation/start, handoff
      persistence, and terminal write; assert no permanent lock or false saved success.
- [ ] Test two senders, replayed/wrong-user continuations, disconnect, expiry,
      delayed checkpoint after cancellation, partial output, and unresolved tool history.
- [ ] Re-run existing stateless BlockNote, credit, and continuation regressions.

**Gate:** a saved conversation never replaces Redis authorization of client tool
execution; a crash cannot leave a conversation locked beyond its lease.

**Implementation:** `SessionRunsService` owns atomic admission, same-message checkpoint
updates, revision fencing and bounded on-access/periodic reconciliation. The specialized
session SSE route accepts one new prompt and loads authoritative sanitized context.
Database admission precedes Redis reservation; handoff persistence precedes token emission;
terminal persistence precedes successful stream finish. Existing Redis task ownership now
includes session/run IDs, while one-shot claims, billing, deadlines and step limits remain
in place. Partial output uses bounded snapshots rather than per-token writes or only
`onFinish`. No migration, UI or deployment changes were required for this stage.

**Evidence:** `nx typecheck ai`, `nx lint ai --fix`, `nx build ai` and `nx test ai`
pass: 109 tests passed, 35 skipped. Lint retains six pre-existing deprecation warnings.
Nineteen new always-runnable generation tests cover validation, sanitization, bounded
history, setup failures, completed server tools, checkpoint/handoff/terminal failures,
wrong-initiator rejection, disconnect and expiry using a controlled model and persistence
substitutes. Existing runnable stateless regressions pass.

**Blocked evidence:** the skipped cases comprise 20 Redis tests and 15 PostgreSQL-related
tests, including the combined PostgreSQL/Redis handoff case. New real-database cases cover
concurrent admission, same-message checkpoint updates, stale cancellation callbacks,
replica reconciliation and late writes after deletion. New Redis cases cover durable-owner
binding, token replay and revision fencing. These were not executed: disposable services
and their test URLs are unavailable. The final three checklist items remain unchecked
until real SQL/cross-store/accounting evidence closes those gates; passing orchestration
tests do not establish database atomicity or the absence of a permanent lock after a crash.
Task 5 UI work follows below; Tasks 6–7 have not started.

## Task 5 — Add shared history UI and session-scoped controllers

**Files:** `packages/ui/src/components/assistant-view.tsx`, new session list/header
components, `hooks/use-assistant-chat.ts`, session query hooks, `lib/assistant-transport.ts`,
`lib/assistant-runner.ts`, and associated tests.

- [x] Use generated React Query helpers for CRUD and the specialized AI SDK
      transport for SSE. Keep URLs/configuration passed through props/context.
- [x] Hydrate a session-keyed Chat from saved UI messages without dispatching tools.
      Map persisted authors to visible attribution without inventing display names.
- [x] Add New conversation, rename, delete confirmation, title/history ordering,
      pagination, shared-visibility notice, and capability-based controls.
- [x] Add loading/empty/error/interrupted states and remote-run composer lock.
      Local polling/focus refresh must not overwrite an active initiating Chat.
- [x] Guard session switching with Stop and Accept/Discard; dispose old callbacks,
      subscriptions, and editor state before binding a new session.
- [x] Add responsive history sheet, keyboard navigation, focus restoration, labeled
      actions, and existing semantic theme tokens.
- [x] Test hydration without execution, stale responses after switching, access-loss
      cache clearing, remote run completion, retry with a new message ID, and API errors.

**Gate:** displaying a stored editing call produces no document write. Current
fork-based review and separate Commit remain functional.

**Implementation:** `AssistantSessionsView` owns discovery/history, generated CRUD queries
and mutations, capability controls and guarded selection. A session-keyed `AssistantView`
reuses the existing live editor/runner. Saved parts render without replaying task events.
Queries isolate viewers and workspace/API scopes, pause during local generation/review,
and discard scoped history on access loss. New prompt and continuation transports remain
separate; cancellation carries only the current live session/run binding. The component
is exported for consumers and mounted in `apps/web` by Task 6.

**Evidence:** All 47 UI unit tests pass, and UI lint passes. Tests cover chronological/deduplicated hydration, no tool execution,
transport allowlists, cancellation binding, legacy requests, fresh retry IDs and API errors.
The Firefox fixture exercises real collaborative BlockNote review and confirms saved pending
tools cause zero Y.Doc changes. Its real query-hook cases cover stale responses, separate
viewer keys, paused polling, remote completion and access-loss cache removal. Component
cases cover independent read/write/delete controls, interrupted display, remote composer
locking, rename focus and history-sheet keyboard focus restoration.

These fixtures use deterministic HTTP/model data, not a deployed backend or Hocuspocus
authentication. They do not establish live cross-service behavior or visual layout at
every viewport. Existing real PostgreSQL/Redis evidence gates remain blocked. The Nx UI
typecheck wrapper encounters a pre-existing stale local compiler shim; the equivalent
root `pnpm exec tsc --build packages/ui/tsconfig.lib.json --runExternalCode` succeeds.

## Task 6 — Wire web deep links

**Files:** `apps/web/app/(workspace)/workspace/[workspaceId]/assistant/` and new
`[sessionId]/` route, boundaries and navigation integration.

- [x] Keep the base assistant route for discovery/new conversations and add a
      session-detail route with error/not-found handling.
- [x] Pass workspace/session IDs, service URLs, and routing callbacks into UI.
- [x] Follow existing guarded server-prefetch/authentication patterns if prefetch
      is used; do not introduce a web AI proxy.
- [x] Verify direct-link loading, reload, browser Back/Forward, cross-workspace
      navigation, missing sessions, and blocked active-review navigation.

**Gate:** a reload restores shared history, not an executable editor task.

**Implementation:** a persistent authenticated assistant layout mounts the shared UI for
both routes. The gateway token subject supplies attribution/cache identity; workspace roles
supply UI capability hints, while AI remains the permission authority. Native history updates
preserve the live controller across session selection. Workspace navigation, same-origin links,
Back/Forward and unload participate in the existing generation/review guard. Missing session
responses remove the old transcript. No AI proxy was added.

**Evidence:** three Node route/identity tests and all 47 UI unit tests pass. Web/UI lint,
root-compiler UI/web typechecks and the direct Next production build pass; the build includes
both assistant routes. The build logs unavailable local Authentik discovery, so it does not
establish working sign-in. The Nx typecheck wrapper still encounters the pre-existing missing
local TypeScript shim; equivalent root compiler checks succeed.

Firefox fixtures exercise actual boundary/shared UI components with deterministic HTTP and a
simulated Next navigation adapter: direct links, reload-equivalent remount without mutations,
Back/Forward, missing/cross-workspace sessions, and Stay/Stop/Continue during generation.
The browser history fixture separately verifies pending-review traversal and link approval.
The real BlockNote fixture also passes, retaining Accept/Discard and zero history-hydration
document writes. These checks do not prove deployed Next RSC navigation, live authentication
or live cross-service behavior. Existing PostgreSQL/Redis/Kafka evidence gates remain open.

## Task 7 — Infrastructure, operational docs, and final checks

**Files:** `deploy/compose/services/ai.yaml`; existing AI Helm/Kubernetes configuration
and encrypted secret references located during execution; AI Docker/build packaging,
`apps/ai/AGENTS.md`, and relevant `docs/src/services/ai/` pages.

- [x] Read deployment guidance, add an AI-owned PostgreSQL dependency/configuration,
      explicit migration step, and Kafka workspace-deletion consumer connectivity.
- [x] Include database readiness without changing independent liveness.
- [ ] Verify migration sequencing for multiple replicas; do not let each pod race
      migrations automatically. Verify an image contains the runner and required deps.
- [x] Document local migration/testing setup, backup/retention expectations, shared
      visibility, interruption/review limits, and deletion behavior.
- [x] Update the outdated AI guidance stating it has no database or Kafka.
- [x] Run affected lint/typecheck/tests and AI/web builds. Render affected deployment
      manifests; a render alone is not proof of working database connectivity/migrations.

Task 7 implementation: Compose now provisions dedicated AI PostgreSQL on port 5436 with
a persistent volume and health check. Local applications still run an explicit migration.
The AI chart uses the existing common-library hook pattern: a hook ServiceAccount at
weight -10, one migration Job at -5, then application resources. The Job uses the same
image, filters explicit environment entries to database settings, and inherits configured
`envFrom` sources. It is not a per-replica init container. Homelab adds `cnpg-ai` and its
generated Secret references plus Kafka broker/stable consumer-group settings. Existing
Secret contents, image pins and release suspension settings are unchanged.

The image build rejects missing entrypoints or unresolved production database/Kafka
dependencies. Operational docs cover privacy, deletion/backup retention, coordinated
restore, interrupted runs, release serialization and schema rollback limitations.
No age-based retention or automatic generation/review resumption was introduced.

Task 7 evidence:

- `nx run ai-chart:gen`, `nx lint ai-chart`, `nx test ai-chart` passed. Four Helm
  contract assertions and two Node render tests cover probes/routing, one migration Job
  with one or three replicas, hook ordering, image parity, CNPG credentials and Kafka.
  The new CNPG manifest also passed strict kubeconform validation.
- `docker compose ... config --quiet` passed without starting containers.
- `nx run ai:prune --configuration=production` passed, including the build. Both
  entrypoints and production `typeorm`, `pg`, `kafkajs` are present in pruned output.
  The compiled migration runner loaded with only database configuration and exited
  nonzero on the deliberately unreachable `127.0.0.1:1`; this is a failure-path smoke,
  **not** a successful migration.
- API/AI/UI/web lint, AI typecheck and tests passed: 109 AI tests passed, 35 integration
  cases skipped. UI tests passed (47), as did three web route/identity tests. Root-compiler
  UI/web typechecks and the direct Next production build passed; the pre-existing stale
  Nx dependency compiler shim remains an environment limitation.

The unchecked migration/image item still requires an actual disposable database and
container image execution, including migration round trip and rollout ordering. Docker
cannot reach its daemon and no test PostgreSQL/Redis URLs are configured. Prior SQL,
cross-store, live Kafka/gateway/auth and full two-user acceptance gates are not established.
The checked-in AI HelmRelease currently has `suspend: false`, contrary to older homelab
guidance; it was left untouched. Publishing these configuration changes may reconcile an
active GitOps release, so obtain deployment approval and verify the pinned image first.

## Evidence budget and acceptance scenario

The implementer owns evidence collection. Reuse focused fixtures; do not duplicate
every assertion in unit, integration, and browser suites.

| Claim                                       | Minimum evidence                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| Migrations and single active run            | Isolated PostgreSQL migration round trip and independent-connection race  |
| Permissions and shared scope                | CRUD integration cases with controlled gRPC identities                    |
| Accounting and one-shot execution unchanged | Existing real-Redis suite plus session-binding cases                      |
| Durable stream outcomes/failure handling    | Deterministic mock-model SSE with injected storage/admission failures     |
| Safe history/editor lifecycle               | Deterministic real-editor browser scenario, not mocked editor state alone |
| Shippable runtime wiring                    | AI build/migration artifact smoke, web build, affected manifest render    |

Two-user browser scenario:

1. Writer A creates a conversation, sends a prompt, and receives a saved response.
2. Member B sees the same conversation and attributed prompt; a read-only B cannot send.
3. Two writers attempt a prompt concurrently; only one generation is admitted.
4. A opens/edits a note; B may read history but cannot execute A's continuation.
5. A resolves Accept/Discard; existing collaborator edits remain intact. Commit is
   still separate and is not inferred from a completed tool call.
6. Reload restores history without editing tools executing. Disconnect/crash exposes
   an interrupted/cancelled run, and the conversation becomes usable after cleanup.
7. A different workspace is denied, removed members lose access, and workspace
   deletion purges history without a late checkpoint recreating it.

Required commands, after confirming current targets:

```sh
nx lint api
nx typecheck ai
nx lint ai --fix
nx test ai
nx test packages/ui
nx lint packages/ui --fix
nx lint web --fix
nx build ai
nx build web
```

Run UI/web typecheck targets if present, and the real-Redis suite with
`AI_TEST_REDIS_URL` pointing only to an isolated test instance. Select/document the
PostgreSQL test URL and isolated cleanup convention before writing DB tests.
Run docs build if rendered documentation structure changes; skip it for these
internal content-only planning files. Report live-stack checks as blocked when
credentials/services are unavailable, not passed.
