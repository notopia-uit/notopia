# AI Tool Runtime 01 — Compatibility Implementation Plan

**Goal:** Establish a compatible SDK/editor/Workflow stack before depending on it.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-01-compatibility-design.md).
**Depends on:** Implementation authorization; no earlier stage.
**Architecture:** Disposable proof first, then the smallest approved dependency/build change. No production workflow rollout.
**Stack:** SDK 6 baseline retained; Workflow candidate investigated but not approved for production.
**Status:** Compatibility investigation began 2026-12-14; **NO-GO for production Workflow cutover** remains. Separately authorized downstream foundation evidence is recorded below; it does not waive the remaining gate.

## Task status and decision

| Task                 | Status                 | Meaning                                                                                                                                      |
| -------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Inventory        | Complete               | Versions and compatibility boundaries recorded.                                                                                              |
| 2 — Build/durability | Partial                | Postgres recovery, two-worker execution, restore and Alpine candidate image pass; actual service image build fails during pnpm installation. |
| 3 — Editor/approval  | Partial                | Combined SDK/Workflow approval passes in the Postgres candidate image; live provider and authenticated editor/Commit remain unverified.      |
| 4 — Decision record  | Recorded, not approved | Evidence is recorded even when the gate fails. The release-confirmation checkbox and stage exit criteria remain unchecked.                   |

The user authorized continuing Stage 01 with the SDK 6 + generic Workflow candidate. This authorizes investigation, not production adoption or Stage 02. A checked evidence item is not a completed task or a passed stage.

## Global constraints / review focus

No mixed-major shared `Chat`, casts to disguise incompatibility, copied BlockNote executor, public hook credentials or secrets serialized as workflow arguments. Do not infer production startup from typecheck.

### Task 1: Inventory and select candidates

**Files:** Read `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `apps/ai/package.json`, `apps/ai/rspack.config.ts`, `apps/ai/Dockerfile`, `apps/ai/project.json`, `packages/ui/src/hooks/use-assistant-chat.ts`, `packages/ui/src/lib/assistant-ai.ts`. Modify this plan's decision record.

**Interface:** Version matrix: package/version/tag, peer/dependency compatibility, Node and artifact requirements, selected integration API.

- [x] Resolve current official docs and package metadata for SDK 7, SDK 6 fallback, BlockNote and matching Workflow/Nest/World releases.
- [x] Trace the shared `Chat`, UIMessage, tool-definition and editor executor boundaries.
- [x] Enumerate SDK migration changes actually used here, including streaming callbacks, stop conditions, accumulated messages/usage and approval APIs.
- [x] Record exact versions and reject incompatible candidates with reasons.

### Task 2: Prove build and durable execution

**Files:** Create temporary `tmp/ai/compatibility/` proof sources and evidence. Potential modifications, only after selection: `apps/ai/rspack.config.ts`, `apps/ai/project.json`, `apps/ai/Dockerfile`, `pnpm-workspace.yaml`, relevant package manifests and lockfile.

**Interface:** Plain serializable workflow input; explicit step adapters; private authenticated application resume boundary; isolated World database.

- [ ] Prove compile/start/step/wait/resume and persistent stream behavior with the selected integration.
  - [x] Local World with compiled CommonJS Nest entrypoint, SDK 6 steps and persisted native SDK chunks.
  - [x] Reuse the application's Nx/Rspack configuration with a disposable proof entrypoint; run its output with isolated production dependencies and a guard rejecting dependency resolution outside the artifact.
  - [x] Selected Postgres World with the Nx/Rspack proof artifact, including an isolated Alpine production-dependency image.
  - [ ] Actual service artifact/dependency graph and image startup.
- [ ] Restart the worker while waiting and while executing; establish what repeats and what is persisted.
  - [x] Combined local proof: approval wait survives restart; interrupted SDK tool step starts twice.
  - [x] Postgres worker/queue recovery and two-worker behavior in the disposable fixture.
- [ ] Prove cancellation signals, settled running work, deadline behavior and worker shutdown.
  - [x] Local private stop hook propagates across the step boundary; waiting/tool/provider-request/active-stream cancellation and fixed-deadline tool cancellation pass. Active branches settle before terminal state.
  - [x] Postgres cancellation/deadline scenarios and bounded worker cleanup.
  - [ ] Real provider cancellation and graceful shutdown under active load.
- [ ] Build actual service artifacts; start them with production dependencies in the image, not a TS development runner.
- [ ] Check prefix/proxy callback routing, network isolation and migration ownership; reject an integration that requires bypassing identity protection on public routes.
- [x] Capture operational limitations of the chosen World, including sensitive data, backup/retention and concurrency behavior; disposable backup/restore and two-worker execution passed, production ownership remains a deployment obligation.

Local and Postgres World proofs, including combined SDK execution in an Alpine candidate image, passed. These do not complete actual service-image startup or the authenticated deployment boundary.

### Task 3: Prove editor and approval compatibility

**Files:** Extend temporary proof and, if justified, existing fixtures in `packages/ui/tests/browser/`; inspect `packages/ui/src/lib/assistant-runner.ts` and `assistant-session.ts`. Retained focused tests: `apps/ai/tests/runtime-approval-compatibility.spec.ts` and `packages/ui/src/lib/assistant-approval-compatibility.spec.ts`.

**Interface:** Version-selected SDK approval request/response and BlockNote-supported executor; no private dependency imports.

- [ ] Exercise a server tool approval request, denial, approval and continued stream on the selected stack.
  - [x] Combined SDK 6 + Workflow local and Postgres/container proofs preserve native approval ID, tool-call ID, exact input and approved output; denial executes no tool.
  - [ ] Real provider, authenticated application decision boundary and production runtime.
- [ ] Exercise real editor synchronization, operations, stop-before-next-operation, Accept and Discard with concurrent Yjs edits.
  - [x] Existing real BlockNote/Yjs browser fixture, with controlled transport.
  - [ ] Real collaborative-provider synchronization and authenticated separate Commit.
- [ ] If considering mixed majors, demonstrate separate chat instances and explicit message/approval conversion; prove no SDK object crosses into the other major.
- [x] Reject the mixed option if isolating it adds a larger or unproven bridge than retaining a compatible single-major stack.

SDK 6 server/client approval mechanics and combined local Workflow/approval execution passed. The existing real BlockNote/Yjs browser fixture passed separately. Real collaborative-provider synchronization, authenticated approval and live Commit remain unverified; the full-stack items stay unchecked. Mixed-major proof is not pursued because no supported isolation bridge was established.

### Task 4: Record findings and go/no-go; release confirmation is separate

**Files:** Modify this plan; dependency/build files only for the approved candidate. Retain a focused regression fixture if it has recurring value; otherwise leave proof material under `tmp/ai/`.

- [x] Record chosen versions, alternatives rejected, commands, actual results and unresolved limitations.
- [x] Run `nx typecheck ai`, `nx test ai`, `nx test packages/ui`, `nx build ai`, `nx build web`, and affected-project lint after retained code changes. Actual results are recorded below; execution alone is not a claim that a check passed.
- [x] Separate fixture success from live deployment proof. Do not count skipped Redis/Postgres tests as passes.
- [ ] Confirm target SDK integration and Workflow deployment path before releasing stages 02–05.

## Verification budget

| Claim                              | Owner                | Minimum evidence                                                 |
| ---------------------------------- | -------------------- | ---------------------------------------------------------------- |
| Selected packages work together    | Stage 01 implementer | Version matrix + one editor/approval proof                       |
| Production artifact starts         | Stage 01 implementer | Built-image startup and streaming request                        |
| Durable runtime is deployable here | Stage 01 implementer | Isolated World restart/resume/cancel and callback security proof |

Later stages reuse these results unless dependency versions, build output or runtime topology changes.

## Exit criteria

- [ ] One exact version/build candidate passes production startup, editor integration, native approval and durable restart/resume/cancel proofs.
- [ ] Security and operational constraints are recorded, with no unresolved blocker hidden behind a dependency override or mock.
- [ ] The selected path is reviewed before downstream implementation. If none passes, record no-go and request a decision rather than dropping scope.

## Decision record — 2026-12-14

### Outcome

**NO-GO. No production candidate has passed the full gate.** Keep the existing SDK 6 dependencies and orchestration unchanged. Do not start stages 02–05 on the assumption that Workflow is deployable.

The candidate remains **plain Workflow 5 orchestration with SDK 6 calls in explicit steps**, retaining the existing shared SDK 6 `Chat` and BlockNote executor. Combined approval, persisted streaming and cooperative cancellation pass with Postgres in a CommonJS Nx/Rspack fixture and an isolated Alpine image. Two-worker execution and a disposable backup/restore pass too. Actual service-image build fails at package-manager installation, while real-provider behavior and the live authenticated/editor path remain unverified.

No root manifest, catalog, lockfile, build, infrastructure or runtime implementation was changed. Two narrow SDK regression tests are retained. All disposable Workflow sources, installs, local databases and raw evidence are under ignored `tmp/ai/compatibility/`.

The existing local UI compiler launcher was stale, pointing to missing TypeScript 7.0.2. A filtered frozen/offline install reported everything up to date without repairing it. The stale generated `packages/ui/node_modules/.bin/tsc` was moved to `tmp/ai/compatibility/evidence/stale-ui-tsc-launcher`, preserving it; command resolution now uses the working root TypeScript 7.1.0-beta launcher. The web build then passed. This is an ignored installation repair, not a toolchain/configuration change.

### Exact version matrix

Registry metadata was fetched on 2026-12-14; raw dependencies, exports, engines and tags are in `tmp/ai/compatibility/evidence/registry.json`. Re-resolve before changing dependencies.

| Surface                | Installed / candidate                                                              | Finding                                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDK 6                  | `ai 6.0.347`, `@ai-sdk/react 3.0.350`, `@ai-sdk/openai-compatible 2.0.96`          | Installed versions match the `ai-v6` tags consulted. Retained without overrides.                                                                      |
| SDK 7                  | `ai 7.1.5`, React adapter `4.0.201`, compatible provider `3.0.105`                 | Released `latest` tags, ESM packages requiring Node >=22. Not selected.                                                                               |
| BlockNote              | Core/React/XL AI `0.55.0` installed; XL AI `0.57.1` latest                         | Both XL AI versions declare `ai ^6.0.5`, React adapter `^3.0.5`, provider-utils `^4.0.2`. Upgrading BlockNote alone does not establish SDK 7 support. |
| Browser runtime        | React `19.3.1`, Yjs `13.6.33`                                                      | Existing shared-Chat/editor fixture passed on this baseline.                                                                                          |
| Workflow               | `workflow 5.10.1`, `@workflow/nest 5.2.5`                                          | Isolated SWC, Nx/Rspack CommonJS and Alpine fixture passed with local and Postgres Worlds.                                                            |
| Postgres World         | `@workflow/world-postgres 5.6.3`                                                   | Postgres 17 fixture passed restart/cancel, two-worker and restore checks; real deployment security remains unverified.                                |
| Agent adapters         | `@ai-sdk/workflow 2.0.127`; `@workflow/ai 5.0.8`                                   | First depends on SDK `7.1.5`; second peers on SDK `^6`, but its DurableAgent path is deprecated in consulted docs. Neither adopted.                   |
| Proof compiler/runtime | Node `26.13.1`, pnpm `12.14.0`, Nest `11.2.7`, SWC core `1.16.30`, SWC CLI `0.8.2` | Nest integration pins SWC core `1.16.30` and Workflow SWC plugin `5.1.1`; generated local config contains an absolute plugin path.                    |

The root catalog has SDK bounds `^6.0.301`, React adapter `^3.0.303`, provider `^2.0.81`, and BlockNote `0.55.0`. Do not confuse those bounds with installed versions.

### Candidate rejection and migration inventory

- **SDK 7 everywhere: rejected for this gate.** Supported shared-Chat compatibility with BlockNote was not established, including the latest published XL AI metadata.
- **Mixed SDK 7 assistant / SDK 6 editor: not selected.** `packages/ui/src/lib/assistant-runner.ts` owns the `Chat<UIMessage>` passed through `assistant-ai.ts` to BlockNote `sendMessageWithAIRequest`. Tool results and continuation messages use that same object. An isolated bridge would be new application behavior, not a backend-only version bump. No cast, override or copied executor is acceptable.
- **Deprecated DurableAgent: rejected for new adoption.** A compatible peer range alone is insufficient.
- **SDK 6 plus generic Workflow: composition proved in the fixture, not adopted.** Remaining production packaging, real-provider and authenticated editor/deployment evidence still block release.

For a future SDK 7 migration, production call sites include `system` and `stepCountIs` in `apps/ai/src/ai/ai.service.ts` and `assistant-stream.ts`; review migration to `instructions` and `isStepCount`. Review core `onFinish` / `onStepFinish` against `onEnd` / `onStepEnd`. Do not mechanically rename UI-message-stream `onFinish`, which is a separate callback boundary. Review aggregate usage and transcript accumulation explicitly; the search did not find production `response.messages` reads requiring immediate replacement. The retained SDK 6 proof uses `needsApproval` and native approval messages; SDK 7's preferred `toolApproval` policy requires its own pinned-version proof.

`UIMessage`, stream chunks, schemas, client tool states and the supported BlockNote executor all cross the server/browser boundary. Browser stop guards, revision fencing, review forks and the empty continuation placeholder must survive any migration.

### Build and runtime findings

The current production build emits `apps/ai/dist/main.cjs` and `migrate.cjs`, with CommonJS externalization despite the package's module type. The image uses Node `26.13.1-alpine3.23`, installs production dependencies with pnpm `10.33.2`, and starts the compiled CommonJS artifact. Neither the successful baseline build nor modern Node alone proves SDK 7 or Workflow startup in that image.

The isolated proof uses the documented Workflow Nest SWC transform, prebuilt Workflow bundles, and both ESM and compiled CommonJS application entrypoints. The follow-up reuses the application's Nx/Rspack configuration with a disposable entrypoint/output override, then runs an isolated Alpine image. It does **not** exercise the real application DI graph or integrate Workflow into the real service manifest/pruning/image path. Steps use serializable data and explicit imports, not Nest injection. A real integration needs separately built Workflow bundles, transformed call sites and deliberate artifact packaging; none was added to production.

Observed local World behavior:

- Nest compiled one workflow and seven steps, started from JavaScript artifacts, and registered runtime routes below `/proof/.well-known/workflow/v1`.
- Setting `WORKFLOW_LOCAL_BASE_URL` to the origin alone caused callbacks to the unprefixed path and HTTP 404. Including `/proof` made the proof execute. This is a tested local configuration finding, not proof of the production Traefik topology.
- A private approval hook survived a worker restart. Resuming completed the run; replay returned exactly the persisted `waiting` and `completed` chunks. The completed pre-wait checkpoint ran once.
- Killing the worker during a ten-second step and restarting caused **two step starts and one finish**. Completed checkpoints did not repeat. This directly demonstrates at-least-once execution risk; a mutation requires owning-service idempotency.
- A fixed deadline won the hook race and produced `expired`; denial produced `denied` without entering the slow step.
- Posting to a private hook's public webhook path returned 404; an unsigned local flow callback returned 401. The disposable application resume endpoint is deliberately unauthenticated and loopback-only: it is **not** an example for production authentication.
- Idle worker shutdown after the recovery proof completed within five seconds. Combined cooperative cancellation now passes locally as described below; graceful shutdown under active load remains unproven. Hard runtime cancellation is not used as a substitute for cooperative abort.

### Resumed investigation: combined SDK 6 + Workflow proof

`src/combined.ts`, `main.mjs` and `combined.mjs` under the disposable directory now provide a fresh-run driver. It creates its own local World directory, starts compiled Nest, restarts only its own worker, checks persisted native SDK chunks and audit events, and stops the worker in `finally`. The final CommonJS run passed nine scenarios:

1. Denial: exact native approval/call/input retained, no tool execution, continued answer stream.
2. Approval: exactly one tool execution in the uninterrupted fixture, exact output and continued answer stream.
3. Restart while awaiting approval: original approval ID remains valid; completed pre-wait work does not repeat.
4. Stop while awaiting approval: no tool starts.
5. Kill during tool execution, restart, then stop: interrupted step starts twice, the recovered branch aborts and settles before terminal state. This remains at-least-once execution, not safe mutation retry.
6. Stop during tool I/O: cancellable I/O aborts, no subsequent provider request starts, and work settles before terminal state.
7. Fixed deadline during tool I/O: same settled cancellation, returning `expired`.
8. Stop during an in-flight provider request: request aborts and settles before terminal state.
9. Stop during an already-emitting model stream: partial text is persisted, stream aborts and settles before terminal state.

**Important failure found and addressed only in the proof:** the first unguarded SDK 6 run attempted a provider call after a cancelled tool; the UI stream could finish before the provider branch settled. The fixture therefore uses supported `wrapLanguageModel` middleware to reject already-aborted calls before provider I/O, forwards signals into tool/provider I/O, tracks active tool/request/stream branches, and awaits their settlement before returning its step. Merely awaiting UI stream consumption is insufficient evidence of settled work. The failing trace remains `evidence/combined-1797230107906-stop-tool.jsonl`. Any production proposal must preserve this behavior and verify it with the real provider, rather than assuming the cookbook's newer agent adapter applies to SDK 6.

The first complete nine-scenario CommonJS batch was `combined-1797230540742`, with per-scenario audit files and worker log. The later Nx/Rspack and isolated-artifact runs repeat that matrix as described below. The earlier ESM run passed seven scenarios. Native SDK segments are persisted as raw chunks across the approval boundary; this does not prove a single browser-consumable/reconnectable HTTP stream or automatic browser-action replay safety.

The provider is `MockLanguageModelV3`, and resume endpoints remain deliberately unauthenticated and loopback-only. These proofs do not establish external-provider behavior, production authorization, billing or real editor/provider synchronization. The later Postgres runs below reuse this same provider limitation.

### Follow-up: Nx/Rspack and runtime-only packaging

`node tmp/ai/compatibility/rspack-build.mjs` imports the real `apps/ai/rspack.config.ts`, retaining its Nx plugin, CommonJS externalization and production optimization. A trailing proof-only plugin replaces the entrypoint with the precompiled proof bootstrap and redirects output under `tmp/ai/compatibility/rspack-dist`. Workflow call sites are transformed by the pinned standalone SWC step **before** Rspack; this does not claim that Rspack's built-in SWC loader supports the Workflow plugin.

The build succeeded, and its output passed all nine local scenarios. Inspection also established two packaging gaps: the current generated application manifest does not include Workflow dependencies, and the Rspack output does not include `.nestjs/workflow` bundles. This is expected without production source/dependency changes; importing the config alone cannot make a deployable Workflow image.

`package-artifact.mjs` creates an explicitly separate fixture artifact: Rspack `main.cjs`, prebuilt `.nestjs/workflow` bundles and an isolated runtime-only manifest/catalog, without direct SWC CLI/compiler dependencies. `pnpm install --prod --offline --ignore-scripts` installed 337 packages there. A Node module-resolution hook rejects every file dependency outside this artifact's real directory, ruling out accidental fallback to the surrounding monorepo installation.

The guarded artifact passed all nine local scenarios: batch `combined-1797232488391`, result `evidence/combined-results-runtime-artifact.json`, log `evidence/combined-1797232488391.log`; audit events live under `runtime-artifact/evidence/`. The worker was stopped by the driver. This initially proved local artifact/dependency closure only; the later isolated image extends it to Alpine and frozen runtime installation, not the actual service's dependency graph, production DI or callback topology.

Reproduction after the standalone SWC and Workflow bundle commands:

1. From the repository root: `node tmp/ai/compatibility/rspack-build.mjs`.
2. From `tmp/ai/compatibility`: `node package-artifact.mjs`.
3. From `tmp/ai/compatibility/runtime-artifact`: `pnpm install --prod --offline --ignore-scripts` (after first resolution, use its generated lockfile with `--frozen-lockfile`).
4. From `tmp/ai/compatibility`: `PROOF_GUARD=1 PROOF_ENTRYPOINT=main.cjs PROOF_CWD=runtime-artifact PROOF_LABEL=runtime-artifact node combined.mjs`.

### Follow-up: real Postgres, Redis and container execution

After the user started Docker, only disposable proof containers were started: PostgreSQL `17-alpine` on loopback port 18436 with tmpfs data, and Redis `7-alpine` on loopback port 18479. No full application stack or existing volume was used. The World bootstrap CLI applied migrations `0000` through `0036` and its queue schema to the isolated `workflow` database.

- **Real infrastructure tests:** `AI_TEST_POSTGRES_URL=postgres://stage01:stage01-local@127.0.0.1:18436/postgres AI_TEST_REDIS_URL=redis://127.0.0.1:18479 nx test ai --skip-nx-cache --output-style=static` passed **146 tests in 16 files, zero skipped**. A preceding cached run still reported the earlier skips and was deliberately not counted as infrastructure evidence. Log: `evidence/ai-tests-infrastructure.log`.
- **Postgres combined matrix:** all nine scenarios passed, including waiting/executing restart, persisted approval/results, stop and deadline settlement. Batch `1797234345246`, result `evidence/combined-results-postgres.json`.
- **Alpine candidate image:** `tmp/ai/compatibility/Dockerfile` uses the service's Node `26.13.1-alpine3.23` and pnpm `10.33.2`, but its own isolated runtime manifest/lockfile. Frozen production installation and all nine scenarios passed without monorepo dependencies. Batch `1797234515340`, result `evidence/combined-results-container.json`; build log `evidence/container-build.log`. This image is not the actual service image.
- **Two-worker execution:** `WORKFLOW_POSTGRES_URL=postgres://stage01:stage01-local@127.0.0.1:18436/workflow node multiworker.mjs` completed eight concurrent approval/tool runs, admitting through one worker and resuming/reading through the other. Both workers handled eight runtime deliveries; each uninterrupted run executed its tool once. Result: `evidence/multiworker-results.json`. Crash recovery still retries interrupted steps; this is not exactly-once mutation execution.
- **Backup/restore:** `pg_dump --format=custom` and `pg_restore --exit-on-error` into disposable `workflow_restore` succeeded. `node verify-restore.mjs` compared row counts and complete-row digests for runs (37), steps (142), events (600), hooks (3), and stream chunks (515); all matched. Results: `evidence/restore-results.json`, dump `evidence/workflow-backup.dump`. This is an unencrypted isolated snapshot, not a production recovery/key-rotation exercise.

The Postgres runs use `WORKFLOW_TARGET_WORLD=@workflow/world-postgres`, isolated per-batch job prefixes, concurrency 5 and a **test-only** stale lock interval of five seconds to bound interrupted-step recovery. Multi-worker concurrency is two per worker. These settings are not production recommendations. Failed intermediate batches remain in the disposable database and audit logs; successful batches have distinct prefixes.

The fixture explicitly manages World startup and shutdown: `onApplicationBootstrap` awaits `getWorld()` then `start()`, while `beforeApplicationShutdown` awaits `close()` before HTTP teardown; `WorkflowModule.manageWorldLifecycle` is disabled for this fixture. Earlier automatic-lifecycle runs did not meet the cleanup budget. An intermediate fixture also mistakenly treated asynchronous `getWorld()` as synchronous and was corrected before the successful runs. Bounded SIGTERM cleanup now passes with a 15-second Postgres budget; shutdown with active production work remains unproved.

**Actual service-image blocker:** `docker build --tag notopia-ai-stage01-baseline:local --file apps/ai/Dockerfile .` reached `pnpm install --frozen-lockfile --prod`, then failed trying to switch to pnpm `12.14.0`: `spawnSync /pnpm/.tools/pnpm/12.14.0/bin/pnpm ENOEXEC`. The Dockerfile installs pnpm `10.33.2`. Log: `evidence/baseline-image-build.log`. This occurred with the existing generated service artifacts, before any Workflow integration; no Dockerfile, manifest or lockfile repair was made. Candidate-image success cannot substitute for this failing production path.

### Security and operational obligations

The target remains a self-hosted Postgres World, not local development storage. The isolated Postgres tests now establish bounded restart/recovery, cross-worker persisted stream reads and snapshot restoration for the fixture. They do not establish the real gateway boundary, production load, high availability or encrypted recovery.

The consulted Postgres World documentation describes a reference implementation, not a production security/scale guarantee. Before adoption:

- Own World bootstrap/schema migrations in a controlled deployment job, separate from application startup; prove compatible SDK/World protocol and rollback handling.
- Restrict runtime callback/manifest/webhook routes at the real network/gateway boundary. Do not expose generic resume tokens or bypass public identity protection based on a generic Nest guard-exemption example.
- Authenticate application decisions, bind initiator/workspace/run/exact tool call and input, recheck live access, and atomically reject replay/conflicting decisions. SDK approval IDs and private hook routing tokens do not provide that authorization.
- Configure encryption keys and access controls: persisted arguments, results and streams can contain sensitive content. Keep credentials out of serialized workflow arguments. Establish retention, backups, restore tests and encryption-key rotation ownership.
- Prove worker startup/shutdown, queue concurrency and stale-job recovery in Postgres; the documented stale-lock recovery window must be considered during interruption testing.
- Preserve the fixed admission deadline, cumulative step budget, single debit and browser revision guards. A generic hook timeout proof is not approval policy or billing verification.

### Evidence and commands

| Evidence                                                                                                                              | Actual result / limitation                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node tmp/ai/compatibility/inventory.mjs`                                                                                             | Registry/installed matrix captured; no workspace dependency edits.                                                                                                                                                                                                                        |
| From `tmp/ai/compatibility`: `pnpm install --ignore-scripts`                                                                          | Isolated catalog install succeeded; root workspace untouched.                                                                                                                                                                                                                             |
| `pnpm exec workflow-nest init --force`                                                                                                | Generated ignored `.swcrc` with pinned SWC plugin path.                                                                                                                                                                                                                                   |
| `pnpm exec swc src --out-dir dist --strip-leading-paths`                                                                              | Compiled proof call site successfully.                                                                                                                                                                                                                                                    |
| `pnpm exec workflow-nest build --dirs src --base-path /proof`                                                                         | Produced prebuilt local bundles successfully.                                                                                                                                                                                                                                             |
| `WORKFLOW_TARGET=local WORKFLOW_LOCAL_DATA_DIR=./world PORT=18086 WORKFLOW_LOCAL_BASE_URL=http://127.0.0.1:18086/proof node main.mjs` | Compiled loopback Nest proof started; restart reused the same local database.                                                                                                                                                                                                             |
| `node verify.mjs`                                                                                                                     | One-shot waiting-restart resume, persisted stream, expiry, denial and private-hook checks passed; run ID in this disposable driver belongs to the recorded run, not a fresh setup.                                                                                                        |
| `node recover.mjs <running-proof-pid>`                                                                                                | Interrupted executing step retried after restart; evidence records two starts, one finish. Driver stops its replacement server.                                                                                                                                                           |
| `pnpm exec swc src --out-dir cjs/dist --strip-leading-paths -C module.type=commonjs`                                                  | Compiled the isolated workflow call sites as CommonJS; `cjs/package.json` declares CommonJS.                                                                                                                                                                                              |
| `pnpm exec swc main.mjs -o cjs/main.cjs -C module.type=commonjs`                                                                      | Compiled the isolated Nest bootstrap as CommonJS.                                                                                                                                                                                                                                         |
| `PROOF_ENTRYPOINT=cjs/main.cjs node combined.mjs`                                                                                     | Nine combined SDK/Workflow scenarios passed against local World; mock provider and private loopback-only hooks. Worker cleanup passed.                                                                                                                                                    |
| `nx typecheck ai`                                                                                                                     | Passed.                                                                                                                                                                                                                                                                                   |
| `nx test ai`                                                                                                                          | Initial run: 111 passed, 35 skipped. Later real Postgres/Redis run with `--skip-nx-cache`: 146 passed, zero skipped. See infrastructure evidence above.                                                                                                                                   |
| `nx test packages/ui`                                                                                                                 | 49 passed across nine files, including two new native client approval cases.                                                                                                                                                                                                              |
| `nx lint ai --fix`                                                                                                                    | Passed with six existing Zod deprecation warnings.                                                                                                                                                                                                                                        |
| `nx lint packages/ui --fix`                                                                                                           | Passed with existing warnings outside the new fixture; no unrelated tracked source changes.                                                                                                                                                                                               |
| `nx build ai --configuration=production`                                                                                              | Baseline production artifact build passed. Reused because retained changes affect tests/documentation only; no image startup or Workflow integration was established.                                                                                                                     |
| `nx build web --output-style=static`                                                                                                  | Passed after preserving/removing the stale local UI compiler launcher. Five prerequisite tasks reused cache; UI compilation and the web build ran. Existing Nx/Next configuration warnings and unavailable Authentik discovery remain; build success is not live authentication evidence. |
| `node packages/ui/tests/browser/run.mjs`                                                                                              | Passed against local Vite and headless Firefox: history hydration made zero writes, Accept/Discard preserved collaborator edits, and streaming/stop behavior passed. An initial stale Vite optimizer import failed; rerun passed without fixture changes.                                 |

The browser command used Vite's `packages/ui/tests/browser/vite.config.mts` and Firefox remote debugging on port 9224 with profile `tmp/ai/firefox-profile`. It is real BlockNote/Yjs execution with controlled transport, not live Authentik/Hocuspocus/billing/Commit evidence.

`node_modules/.bin/tsc -p tmp/ai/compatibility/tsconfig.json` also passed strict typechecking of the disposable Workflow/SDK sources. The pre-approval negative-test tool has an explicit input/output signature to avoid inferring `never` from its intentionally throwing executor.

Raw results include `evidence/{registry.json,local-results.json,execution-recovery.json,execution-recovery.log,workflow-server*.log,combined-results*.json,combined-*.jsonl,combined-*.log,ai-tests.log,ui-tests.log,ai-typecheck.log,ai-lint.log,ui-lint.log,web-build.log,web-build-resumed.log,editor-browser.log}` under the disposable directory. The original `web-build.log` records the earlier failure; `web-build-resumed.log` records the successful follow-up.

### Blockers and resumption criteria

1. **Infrastructure blocker resolved for investigation:** Docker, isolated Postgres/Redis, migrations, recovery, container execution, two-worker delivery and backup/restore passed. This is not authorization to start the full stack or reuse existing volumes.
2. **Local compiler blocker resolved:** stale UI launcher preserved under disposable evidence; root compiler used successfully. Web build now passes without manifest/lockfile changes.
3. **Actual image foundation verified on 2026-12-16:** normal Nx prune and pnpm 10.33.2 frozen production installation work without a repair script. Subsequently authorized Task 1 adds the pinned Workflow transform and bundles to this real image. Both the non-root/read-only verification worker and actual application start successfully. See [Task 1 evidence](2026-12-14-ai-tool-runtime-05-workflow.md#completed-foundation-and-evidence).
4. **Private foundation boundary verified, not assistant migration:** callbacks bind only loopback 8087. The actual public listener returns 404; the real gateway returns 401 unauthenticated and 404 with a fixture identity. Controlled World bootstrap, schema checks, independent readiness and bounded shutdown pass. Kubernetes changes were **UNDONE / removed from scope on 2026-12-17** at the user's request; earlier chart tests concern withdrawn code, not Kubernetes support. Durable assistant exact-call resume and real-provider cancellation remain outside this foundation.
5. **Real provider/editor smoke now passes (2026-12-16):** separately authorized controlled live proof used the actual service image, Authentik/gateway, real configured provider and Hocuspocus editor. Native provider approval/denial passed; actual assistant editing, concurrent-edit Discard, Accept and a subsequent explicit Commit (200) passed. A missing trusted session/run binding in continuation metadata was repaired and regression-tested before rebuilding the image. Real-provider cooperative cancellation remains unverified; mock cancellation evidence does not establish it. See the [controlled live evidence](2026-12-14-ai-tool-runtime-05-workflow.md#controlled-authenticated-live-follow-up).

Image-build verification, controlled live smoke and separately authorized Stage
05 Task 1 foundation are now complete. The actual image's private wait survives
forced restart and resumes with persisted streaming; all 206 real-store AI tests
pass with zero skips. Workflow is installed but disabled by default and does not
own assistant runs. Real-provider cooperative cancellation and the integrated
durable assistant path remain unproven. Do not mark Stage 01 passed by weakening
its original acceptance criteria or confuse this foundation with assistant cutover.

Cleanup: both owned Postgres/Redis containers were stopped and removed after the snapshot checks; the failed image-build container was removed. Raw evidence and the disposable database dump remain under `tmp/ai/compatibility/`. The host Docker daemon and proof images were left intact.

The fixture artifact's `pnpm install --prod --offline --ignore-scripts --frozen-lockfile` and strict proof-source typecheck passed. Planning-document whitespace/relative-link checks remain separate from runtime evidence.
