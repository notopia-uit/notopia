# AI Tool Runtime 05 — Workflow Implementation Plan

**Goal:** Replace ephemeral continuation orchestration with one durable execution authority.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-05-workflow-design.md).
**Depends on:** Stages 01–04; exact integration/version/security decisions recorded.
**Architecture:** Plain workflow/steps, authenticated application adapters, separate application history and Redis accounting.

### Task 1: Install and package the proven runtime

**Files:** Modify catalog/manifests/lockfile, `apps/ai/{rspack.config.ts,project.json,Dockerfile}`, `src/{app.module.ts,config.ts,config.factory.ts,env.validation.ts,health.controller.ts}`; create `src/workflow/` integration/configuration files selected by stage 01.

**Interfaces:** Selected World lifecycle, private callback handlers, explicit migration entrypoint and readiness contract.

- [ ] Apply only the stage 01 proven package/build integration; verify workflow and step bundles are included in the image.
- [ ] Resolve runtime secrets/configuration server-side, outside serialized workflow arguments.
- [ ] Implement worker startup/readiness/drain/shutdown and separate controlled migrations.
- [ ] Read `deploy/compose/AGENTS.md` and chart guidance before infrastructure changes.
- [ ] Update `deploy/compose/services/ai.yaml`, Traefik routing and the actual AI chart discovered under `deploy/` for private callbacks, network restrictions and migration jobs.
- [ ] Define runtime data access, encryption, retention, backup and restore ownership; do not expose generic hook resume routes publicly.

### Task 2: Persist application/runtime binding and reconciliation

**Files:** Modify `src/database/entities/ai-run.entity.ts`, explicit migrations and migration index, `src/sessions/{session-runs.service.ts,session-transcript.ts}`; create `src/workflow/{run-binding.service,run-reconciliation.service}.ts`.

**Interfaces:** Stable application admission identity ↔ workflow execution; fencing revision; start/pending/terminal projection and recoverable uncertain state.

- [ ] Model binding and pending references without persisting public resume credentials.
- [ ] Extend active-run uniqueness and deletion checks to every nonterminal wait state.
- [ ] Handle crash after run admission, after quota reservation, after workflow start but before binding, and after runtime completion before application finish.
- [ ] Reconcile by stable execution identity; never create a replacement run, duplicate model start or refund uncertain started work.
- [ ] Fence workspace deletion and late callbacks under existing parent locks; never upsert deleted records.
- [ ] Replace old fixed-expiry reconciliation semantics with deadline/runtime-aware rules while retaining bounded scans.

### Task 3: Implement durable assistant orchestration

**Files:** Create `src/workflow/assistant.workflow.ts`, `steps/{generate,execute-server-tool,checkpoint}.ts`, plain infrastructure adapters and wait/cancel helpers; modify `ai/assistant-runtime.ts`, admission/results/cancellation/approval services and tool context.

**Interfaces:** Serializable owner/run/budget/context references; explicit pending approval/browser call; exact result; terminal outcome. Secret and Nest DI objects never cross the step boundary.

- [ ] Start one execution per admitted run with fixed deadline and cumulative model-step count.
- [ ] Stream/checkpoint through the selected SDK/Workflow facilities; do not assume returning a workflow value streams it.
- [ ] Suspend/resume through the existing authenticated approval and client-result services; validate owner, revision, call/input and deadline before private hook consumption.
- [ ] Preserve one credit for admission and no second monthly debit on resume; acquire/release rate/concurrency leases around actual execution.
- [ ] Disable unsafe retries around unproven side effects. Reads may retry only within the fixed budget and safe error policy.
- [ ] Fence cancellation before signaling abort, wait for the active branch as supported, persist final state and reject late results.

### Task 4: Add status/reconnect and safe browser attachment

**Files:** Create run status/events path files under `api/ai/paths/`, modify schemas/openapi and regenerate; modify `assistant-runs.controller.ts`, UI `assistant/{transport,runner,protocol}.ts`, hooks and live/history rendering.

**Interfaces:** Authorized run status, ordered event cursor/reconnect or stage 01 proven equivalent, fresh live browser attachment.

- [ ] Specify status visibility versus initiator-only resume/cancel; readers do not gain live action rights.
- [ ] Prove replay ordering and deduplication; reconnect streams are display data until a fresh authorized pending-action handshake.
- [ ] Ensure navigation/dispose cannot execute queued actions or silently restore a fork; unavailable browser targets expire/interruption safely.
- [ ] Change assistant disconnect behavior deliberately; preserve request-bound editor abort and explicit Stop behavior.
- [ ] Regenerate contracts and test the real prefix/gateway route path.

### Task 5: Cut over and remove the legacy authority

**Files:** Remove obsolete assistant-only code from `src/usage/assistant-task.{service,scripts}.ts`, old continuation/request types and old `POST /ai` branches once unused; modify usage/session wiring and UI transports. Preserve `usage.service.ts`/`usage.scripts.ts` accounting.

- [ ] Inventory active legacy tasks, stop new admissions, drain or fence them and document the bounded transition.
- [ ] Enable Workflow admissions only after binding/reconciliation and private routing checks pass.
- [ ] Remove old one-shot continuation-token machinery and stage 04 temporary authority when Workflow owns those waits.
- [ ] Remove stage 02 legacy route adapters and temporary re-exports after caller checks.
- [ ] Define rollback: fence/drain Workflow before reverting admissions; schema rollback is not an execution rollback.

### Task 6: Verify real persistence and failure boundaries

**Files:** Create `apps/ai/tests/{workflow,workflow-recovery,workflow-cancellation}.spec.ts`; extend integration configuration and UI browser fixtures.

- [ ] Restart while waiting, generating and checkpointing; resume once with the original deadline and no extra debit.
- [ ] Inject failure between admission/reservation/start/bind and finish/checkpoint; reconcile to one execution and a truthful application outcome.
- [ ] Race cancel with decision/result/model completion and workspace deletion; no post-fence effects or record resurrection.
- [ ] Disconnect/reconnect a viewer; replay no document effects and expose no private resume handles.
- [ ] Test callback access through actual ingress plus direct-backend denial.
- [ ] Run real-store tests, built-image migration/startup/shutdown, affected suites/typecheck/lint and builds.

## Verification budget / exit

Stage 05 implementer owns durable state, recovery and cancellation. Use isolated real World/Postgres/Redis plus a deterministic provider, not only mocked hooks. Reuse approval/UI tests for unchanged authorization and review behavior. A skipped backing-service suite blocks the durable-runtime claim. Exit requires single runtime authority, safe reconnect and an executable drain/rollback procedure.
