# AI Tool Runtime 05 — Workflow Implementation Plan

**Goal:** Replace ephemeral continuation orchestration with one durable execution authority.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-05-workflow-design.md).
**Depends on:** Stages 01–04; exact integration/version/security decisions recorded.
**Architecture:** Plain workflow/steps, authenticated application adapters, separate application history and Redis accounting.

**Status (2026-12-17):** Task 1's application/local foundation is complete under separate foundation authorization:
pinned runtime, actual-image bundles, private lifecycle, controlled migration,
readiness, local Compose configuration and operational guidance are implemented and
verified below. It is disabled by default and does not own assistant runs.
Task 2 was separately authorized and completed on 2026-12-17: private binding,
recovery and deletion cleanup. Task 3's backend orchestration was separately
authorized and completed on 2026-12-17, with actual-image restart/continuation,
provider-HTTP cancellation and accounting evidence below. Tasks 4–6 have not
started. Public admission still uses Redis; there is no runtime cutover.
Stage 01's broader production gate remains **NO-GO**;
in particular, real-provider cooperative cancellation is not established by this
foundation proof. No assistant cutover or production rollout is authorized.

**Kubernetes: UNDONE / out of scope (2026-12-17).** At the user's request,
all Workflow chart/template/test/generated-schema changes and the migration Job
were removed. Kubernetes integration is not this user's responsibility and will
not be reintroduced without separate authorization. Earlier chart test results
are historical evidence for withdrawn code, not a supported deployment feature.

### Task 1: Install and package the proven runtime

**Files:** Modify catalog/manifests/lockfile, `apps/ai/{rspack.config.ts,project.json,Dockerfile}`, `src/{app.module.ts,config.ts,config.factory.ts,env.validation.ts,health.controller.ts}`; create `src/workflow/` integration/configuration files selected by stage 01.

**Interfaces:** Selected World lifecycle, private callback handlers, explicit migration entrypoint and readiness contract.

- [x] Verify the existing actual-image build path before changing runtime dependencies; retain normal Nx prune without a custom repair script.
- [x] Apply the stage 01 proven package/build integration; verify workflow and step bundles are included in the actual image.
- [x] Resolve runtime secrets/configuration server-side, outside serialized workflow arguments.
- [x] Implement worker startup/readiness/drain/shutdown and separate controlled migrations.
- [x] Read `deploy/compose/AGENTS.md` before local infrastructure changes.
- [x] Update Compose and verify existing Traefik routing without adding any public callback route. The private listener is loopback-only.
- [ ] **UNDONE / OUT OF SCOPE:** Kubernetes chart configuration, migration Job and Workflow-specific chart tests; removed at the user's request on 2026-12-17.
- [x] Define runtime data access, encryption, retention, backup and restore ownership; do not expose generic hook resume routes publicly.

#### Completed foundation and evidence

- Catalog/application pins: `workflow 5.10.1`, `@workflow/nest 5.2.5`,
  `@workflow/world-postgres 5.6.3`, SWC plugin `5.1.1` for the existing core
  `1.16.30`. Existing SDK/editor registry resolutions were not upgraded.
- `workflow-loader.cjs` transforms only `.workflow.ts` call sites. The trailing
  Rspack plugin installs that rule **after** Nx config replacement and generates
  `.nestjs/workflow` bundles after emit. The normal Nx prune and Docker frozen
  production install remain; no manifest/lockfile repair script was reintroduced.
  Docker now checks the CLI, manifest, workflow and step bundles explicitly.
- `WorkflowHost` is opt-in and uses a separate Nest listener on `127.0.0.1:8087`.
  Public AI controllers remain on 8086. It requires a valid encryption key ring,
  checks the pinned World migration journal and initialized queue, starts workers,
  removes readiness before closing World, then closes the listener/connections.
  Failed startup also closes allocated resources.
- World bootstrap is a separate CLI command, never application
  bootstrap. The pinned Graphile implementation still invokes its own queue
  migration check at worker startup; this is not a claim that its internal
  migration routine was removed. Bootstrap the identical image first and apply
  least-privilege deployment roles.
- Compose adds an opt-in, separate Workflow database. No Workflow Kubernetes
  configuration or migration hook is retained.
- [Operations and ownership](../../src/services/ai/workflow-operations.md)
  define key history, privileged access, retention approval, coordinated backup/
  restore and release responsibilities. Automatic age pruning is deliberately off
  until the data owner approves a window.

Fresh evidence under `tmp/ai/stage05-foundation-*`:

| Claim                               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production dependency/artifact path | Normal `nx run ai:prune --configuration=production`, then actual `apps/ai/Dockerfile` build; CommonJS CLI starts the transformed workflow from the packaged manifest.                                                                                                                                                                                                                                                                                                                                                                                         |
| Real storage regression             | `AI_TEST_POSTGRES_URL=… AI_TEST_REDIS_URL=… nx test ai --skip-nx-cache --output-style=static`: **206 passed, 21 files, zero skips**.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Migration/start/restart/security    | `AI_WORKFLOW_IMAGE=notopia-ai-foundation:local AI_WORKFLOW_POSTGRES_URL=… node --test apps/ai/tests/workflow-image.test.mjs`: passes against a **fresh disposable database**. Refuses an unmigrated schema, explicitly bootstraps it, runs a non-root/read-only worker, persists a private wait, survives SIGKILL, resumes privately and replays exactly `waiting`/`approved`. Another container cannot reach private port 8087. SIGTERM cleanup is bounded. Recovery uses an isolated-test stale-lock timeout of 5 seconds, not a production recommendation. |
| Actual application DI/lifecycle     | The real `main.cjs`, with isolated application/World databases, Redis and Kafka, starts with Workflow enabled. Both gateway and direct readiness return 200. Independent World-table unavailability returns 503 with Redis/application PostgreSQL still up, then returns 200 after restoration (`readiness.json`). Normal shutdown finishes without forced kill (`shutdown.json`).                                                                                                                                                                            |
| Public callback exclusion           | Direct public flow/webhook probes return 404. The real gateway's `/ai/.well-known/workflow/v1/flow` returns 401 without identity and 404 with a real fixture Authentik JWT (`public-boundary.json`). Root API-host requests without `/ai` are routed elsewhere, not to the private listener; no availability/security claim is inferred from that unrelated backend's 502.                                                                                                                                                                                    |
| Chart and source checks             | Chart generation, lint and tests pass, including enabled migration and non-exposure assertions. AI lint/typecheck/build pass.                                                                                                                                                                                                                                                                                                                                                                                                                                 |

The chart row above records the earlier test run only. That code was subsequently
withdrawn on 2026-12-17; it is not part of the retained implementation.

The initial build experiments exposed two integration mistakes, both corrected:
Nx replaced an earlier workflow loader rule, leaving untransformed call sites;
and bundling rewrote direct `require.resolve` into a module ID. The trailing rule
and runtime `createRequire` lookup now pass the actual image checks. A disposable
Kafka tmpfs permission error and a test/private-listener port collision were
fixture setup failures, not successful proof or production fixes.

The final artifact also resolves its bundles/package journal independently of the
current working directory; the read-only worker test runs from `/`. The image
test refuses initialized World/queue storage before starting any worker, and
that refusal was tested separately (`nonempty-db-rejection.log`).

Cleanup is complete: all owned fixture/application/worker containers were removed,
temporary encryption environment files were deleted, and the original 14 user
containers remain running. No user volumes or notes were used by the foundation
checks. `cleanup.json` records the final state. Docs build and UI typecheck pass.

Limits: the foundation workflow carries only an ID and a harmless private
decision. It does not call the model, access a user's note, reserve a credit,
resume an assistant, expose a generic HTTP resume API, or replace Redis task
authority. Forced termination can repeat steps. The withdrawn chart verification
does not establish Kubernetes support or production backup durability. Real-provider
abort/settlement remains a separate gate. Task 2 requires separate authorization.

#### Prerequisite packaging evidence

**Correction after comparison with document:** the earlier diagnosis mixed the
intermediate build-only manifest with deployment output. A fresh build includes
the root package-manager selection and workspace references; Nx prune then
removes that selection and rewrites the workspace references for deployment.
Both AI and document have this same sequence. Installing pnpm 12 in the image
introduced a stricter local-dependency validation failure that did not establish
a failure of the original pnpm 10 deployment path.

The custom preparation script, its dedicated tests and extra `package` target
were unnecessary and have been removed. AI's Dockerfile and target dependencies
are restored to their original configuration. No manifest cleanup, lockfile
rewrite, dependency change or library upgrade is retained.

Fresh evidence under `tmp/ai/packaging-review-*`:

- `nx run ai:prune --configuration=production --skip-nx-cache` passes.
- `nx run document:prune --configuration=production --skip-nx-cache` passes.
- AI's original Dockerfile with pnpm 10.33.2 completes its frozen production
  install using fresh prune output, without the script.
- Document's unchanged Dockerfile also completes its frozen production install
  using fresh prune output. Search worker was compared by configuration only;
  its image was not built.
- The AI image loads production `typeorm`, `pg`, `kafkajs`, `@nestjs/core`
  and `ai` without monorepo dependency fallback.

For direct Docker builds, run Nx prune first. The existing Nx `docker:build`
target already depends on prune. The root development package-manager pin does
not by itself require replacing the version used for the generated deployment
output; test the complete existing path before introducing a workaround.

Dependency loading is not service startup, migration execution, callback security,
Workflow lifecycle, provider cancellation or authenticated editor/Commit proof.
The existing user stack and volumes were not modified or used by this check.
Do not check the remaining Task 1 items or clear Stage 01 from this image build.

#### Controlled authenticated live follow-up

With separate user authorization, the actual packaged service image applied its
application migrations, started and passed gateway readiness. The existing local
Authentik, gateway, authorization, note, billing and document services were used
with one disposable workspace/note and a separately authorized temporary local
billing fixture. No Stripe request or existing-note edit was made.

Evidence under `tmp/ai/stage05-task1-*`:

- `provider-results.json`: the configured real provider completed native SDK 6
  approval and denial rounds with a harmless local proof tool; approved executed
  once and denied executed zero times. This is not a registered product mutation.
- `live-summary.json` and `live-editor.json`: actual authenticated assistant UI
  execution traversed the real gateway and collaborative document service.
  Admission and two browser-result requests returned 200 with the same
  task/session/run binding and original deadline.
- `live-concurrent-before.json` / `live-concurrent-discard.json`: an independent
  regular-note editor connected through Hocuspocus changed canonical content
  during the proposal. Discard removed the suggestion while preserving the
  collaborator's paragraph; no Commit request was sent by Discard.
- `live-manual-commit-final.log`: Accept retained both the collaborator's content
  and proposal B without sending Commit. A subsequent explicit Commit click sent
  exactly one document Commit request, which returned 200.

The live path revealed a genuine handoff bug: continuation metadata omitted the
session/run binding required by the runner. `AssistantRuntime` now returns those
identifiers from the trusted task owner, and the session-generation regression
asserts the emitted binding and unchanged deadline. The actual production image
was repackaged/rebuilt before repeating the live proof. No client fence was
weakened.

The focused AI suite passes 147 tests with 49 backing-service tests skipped;
these skips are not fresh store evidence. The regression, AI typecheck/lint
and normal image build pass. The live run used the earlier pnpm 12 workaround
image; the later fresh original-path builds above establish that the workaround
is unnecessary, not a second live-editor smoke. Two real-provider connection
timeouts preceded the successful final manual-Commit attempt; an earlier delayed
attempt encountered normal document auto-commit and was not counted as explicit
Commit evidence.

Cleanup completed: the temporary billing subscription/account and disposable
workspace were deleted; temporary credential files were removed. Only owned
application/browser processes, the proof AI container and the two infrastructure
containers started for this proof were stopped. The original 14 user containers
remain running; no volumes were removed. `live-cleanup.json` records deletion.

**Historical live-smoke limit:** that earlier smoke did not prove Workflow
packaging/private callbacks; the completed foundation above now covers those
claims separately. It still does not prove cooperative cancellation of a real
provider branch or authorize Task 2. The SDK 6/Redis assistant remains unchanged
apart from the trusted handoff repair.

### Task 2: Persist application/runtime binding and reconciliation

**Files:** Modify `src/database/entities/ai-run.entity.ts`, explicit migrations and migration index, `src/sessions/{session-runs.service.ts,session-transcript.ts}`; create `src/workflow/{run-binding.service,run-reconciliation.service}.ts`.

**Interfaces:** Stable application admission identity ↔ workflow execution; fencing revision; start/pending/terminal projection and recoverable uncertain state.

- [x] Model binding and pending references without persisting public resume credentials.
- [x] Preserve active-run uniqueness and deletion checks for every nonterminal wait state.
- [x] Handle crash after run admission, after quota reservation, after workflow start but before binding, and after runtime completion before application finish.
- [x] Reconcile by stable execution identity; never create a replacement run, duplicate model start or refund uncertain started work.
- [x] Fence workspace deletion and late callbacks under existing parent locks; never upsert deleted records.
- [x] Replace old fixed-expiry semantics for managed runs with deadline/runtime-aware reconciliation and bounded, rotating scans.

#### Task 2 implementation and evidence

**Completed 2026-12-17; not assistant cutover.** `RunBindingService`,
`RunReconciliationService` and `WorkflowExecutionService` are internal adapters.
No controller, public decision envelope, UI transport or admission owner has been
switched to them. Existing assistant execution remains SDK 6 plus Redis.

- The explicit `WorkflowRunBinding1797465600000` application migration adds nullable
  `workflowPhase`, unique `workflowRunId` and a bounded pending reference
  (`kind/toolCallId/approvalId`). Existing runs remain unmanaged. Neither public
  history nor run summaries expose these private fields.
- Phases are `admitted → reserving → reserved → starting → bound`. The caller must
  persist `reserving` **before** contacting accounting, and confirm `reserved` only
  after the original reservation is known to have started. An uncertain accounting
  result is not retried, refunded or treated as confirmed by reconciliation.
  Actual admission/accounting orchestration is Task 3.
- Starting uses the pinned SDK's atomic `start({ hook })` identity
  `ai:run:<applicationRunId>`, retained through the original deadline plus one day.
  It is a private, derived identity, not an additional public action/batch ID.
  Never open/dispose that reserved identity hook from the assistant workflow.
  Concurrent calls resolve the original execution; uncertain SDK errors leave
  the persisted start intent recoverable instead of admitting a replacement.
- Reconciliation reads World outside the transaction, then locks the parent and
  rechecks revision before binding or projecting terminal state. Known completion
  before the deadline remains completion even when projection happens later.
  Missing bound runs interrupt; World outages preserve uncertainty. A start
  candidate with no created run is not falsely marked bound and can be fenced
  through its SDK cancellation identity at expiry.
- Existing active statuses/index cover running, approval and browser waits. The
  legacy expiry sweep skips managed rows. The enabled reconciler checks at most
  100 active rows and 100 cleanup intents per tick with rotating cursors; shutdown
  awaits its background pass. Neither reconciliation nor cleanup accesses billing,
  starts a model, extends the deadline or creates a new prompt.
- `ai_workflow_cleanup` deliberately has no session foreign key. Workspace purge
  and idle-session deletion retain minimal run/deadline/runtime references under
  the same parent lock. Tombstones survive an early scan before a racing start
  becomes visible and remain through the start-retention window. Cleanup cancels
  discovered live executions; it does not restore application records.
  `requireExecution` rejects deleted, terminal, expired or mismatched callbacks.
- Application rollback refuses active managed runs or retained cleanup intents.
  Drain/fence and reconcile first; schema rollback is not execution rollback.

Verification (isolated stores and actual packaged artifact):

Final fresh result: **223 tests passed across 23 files, zero skips**. The rebuilt
image's restart/idempotent-start test also passes with zero skips; see
`tmp/ai/stage05-task2-{infrastructure-tests,image-tests}.log`.

| Claim                                                                   | Evidence                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration/schema, scope, concurrent binding and all existing invariants | `AI_TEST_POSTGRES_URL=… AI_TEST_REDIS_URL=… nx test ai --skip-nx-cache --output-style=static`; fresh full-suite result is recorded in `tmp/ai/stage05-task2-infrastructure-tests.log`.                                                                                                                                                                                                                   |
| Cross-store failure boundaries                                          | Real PostgreSQL with controlled World adapter faults covers unconfirmed reservation, lost start response, missed completion, outage, stale projection, runtime failure/cancel/missing, deadline, reserved candidate, deletion/start race, private pending references and fairness beyond 100 parked runs. No provider/tool execution is simulated as a durable assistant.                                |
| Actual SDK idempotent identity                                          | Fresh disposable World/PostgreSQL plus rebuilt image: `AI_WORKFLOW_IMAGE=notopia-ai-binding:local AI_WORKFLOW_POSTGRES_URL=… node --test apps/ai/tests/workflow-image.test.mjs`. Repeating the same start before restart, after SIGKILL recovery and after completion returns the same execution ID; lookup finds its persisted completion timestamp and stream contains only one waiting/approved pair. |
| Build and source boundaries                                             | AI lint/typecheck, normal production prune/build and actual Dockerfile frozen install pass. Public contracts and Kubernetes files are unchanged.                                                                                                                                                                                                                                                         |

The database fault tests isolate application persistence from controlled World
responses; the image test independently verifies the real SDK/World start identity.
This is not proof of durable assistant generation, lease recovery, collaborative
reconnect, cooperative provider cancellation or exactly-once external mutation.
Those remain later tasks. Kubernetes stays explicitly out of scope.

Verification used only two owned disposable containers with tmpfs PostgreSQL and
isolated Redis, plus the test's owned image worker. No existing application store,
workspace or volume was used. Cleanup removes those containers and temporary
image-test key files, leaving the user's stack and Docker daemon unchanged.

### Task 3: Implement durable assistant orchestration

**Files:** Create `src/workflow/assistant.workflow.ts`, `steps/{generate,execute-server-tool,checkpoint}.ts`, plain infrastructure adapters and wait/cancel helpers; modify `ai/assistant-runtime.ts`, admission/results/cancellation/approval services and tool context.

**Interfaces:** Serializable owner/run/budget/context references; explicit pending approval/browser call; exact result; terminal outcome. Secret and Nest DI objects never cross the step boundary.

- [x] Start one execution per admitted run with fixed deadline and cumulative model-step count.
- [x] Stream/checkpoint through the selected SDK/Workflow facilities; do not assume returning a workflow value streams it.
- [x] Suspend/resume through the existing authenticated approval and client-result services; validate owner, revision, call/input and deadline before private hook consumption.
- [x] Preserve one credit for admission and no second monthly debit on resume; acquire/release rate/concurrency leases around actual execution.
- [x] Disable unsafe retries around unproven side effects. Reads may retry only within the fixed budget and safe error policy.
- [x] Fence cancellation before signaling abort, wait for the active branch as supported, persist final state and reject late results.

#### Task 3 implementation and evidence

`assistant.workflow.ts` owns one original deadline, private stop hook and successive
private decision/result hooks. Plain step inputs carry trusted owner/run,
server-owned messages and budget; step-local factories resolve credentials and
construct infrastructure adapters, not a Nest container. Generation and resume
steps have zero automatic retries. New registration/debit occurs only at initial
admission; each executing segment acquires its own accounting lease.

`AssistantOrchestrationService` is an internal admission/continuation adapter.
Existing approval, client-result and cancellation owners delegate **only already
Workflow-managed records** to it, after preserving header checks. Live permission,
initiator, exact call/input, original deadline and application execution fences
are checked again before private hook delivery and tool execution. Consumed
approval outcomes are retained in a private World stream for stable identical/
opposite retry errors. A concurrent hook loser is rejected, not executed again.

The private wait snapshot contains original context and hook routing; neither
enters public chunks. A private segment boundary cursor lets an ordinary existing
HTTP continuation return only its next SDK segment. This is not a reconnect API
or permission to replay browser actions. Public `token` compatibility text is not
a hook credential; authenticated exact pending-call state is authoritative here.
The legacy Redis path still validates its real one-shot token.

Stop persists the application fence first, then signals the private hook. The
workflow aborts and awaits the running generation, including tracked provider
and tool promises, before finalizing/releasing capacity. Cleanup signals this
assistant workflow cooperatively instead of hard-cancelling its active branch.
Terminal success is checkpointed before its final stream chunk is written.
Already completed external effects are not undone; an SDK/remote process crash
still does not imply exactly-once mutation.

Fresh verification:

- `AI_WORKFLOW_ASSISTANT_IMAGE=notopia-ai-orchestration:local
  AI_WORKFLOW_ASSISTANT_POSTGRES_URL=… AI_WORKFLOW_POSTGRES_URL=…
  AI_TEST_POSTGRES_URL=… AI_TEST_REDIS_URL=…
  nx test ai --skip-nx-cache --output-style=static` passes the complete suite,
  including the opt-in image test: **236 tests passed across 26 files, zero
  skips**, recorded in `tmp/ai/stage05-task3-final-tests.log`.
- The image test uses real World/application PostgreSQL and Redis, the real
  packaged non-root/read-only worker, controlled gRPC protocol fixtures and an
  actual local OpenAI-compatible streaming HTTP server. It survives SIGKILL
  while awaiting a browser result, resumes through the authenticated application
  adapter, emits only the next segment and records completion. Original deadline
  and one monthly debit are unchanged by restart/resume.
- A second prompt holds a provider HTTP response open. Stop disconnects that
  response, waits for settled execution, leaves zero capacity leases, and records
  cancellation. A third prompt verifies the same behavior at its fixed admission
  deadline. Late/consumed results do not call the provider or debit again.
- Native approval/denial tests use the real SDK and a test-only sensitive tool:
  approved executes once, denied zero times; exact inputs, cumulative steps,
  persistence-before-publish, multiple-call rejection and lease settlement are
  asserted. Application-boundary tests separately cover dispatch, live revocation,
  execution fencing, stable consumed decisions and server-owned initial history.
- AI lint/typecheck, normal production prune and actual Dockerfile build pass.
  Kubernetes, public API schemas, UI and SDK versions are unchanged.

The initial packaged assistant exposed workspace protobuf imports that the
foundation workflow did not exercise. The official builder now treats the
monorepo as its local module root, bundling these workspace dependencies instead
of leaving Node-unsafe extensionless imports. Shared TypeScript decorator/path
settings are inherited by both application and Workflow builds. No protobuf
generated source or custom post-build dependency patch was introduced.

Limits: the HTTP provider and gRPC services are deterministic fixtures, not a
fresh external-provider cancellation or live collaborative UI proof. Native
approval is tested with controlled World writers; the actual-image recovery path
uses the existing browser tool, without installing a fake production sensitive
tool. Task 4 owns reconnect/fresh browser attachment; Task 5 owns admission
cutover/removal of Redis task authority. Neither is started by Task 3.

Cleanup removes the two owned tmpfs PostgreSQL/Redis containers and the image
worker, plus its temporary input/key files. The user's existing stack, stores,
notes and volumes are not used or stopped; Docker remains in its prior state.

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
