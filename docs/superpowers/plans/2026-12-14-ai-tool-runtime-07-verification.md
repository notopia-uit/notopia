# AI Tool Runtime 07 — Regression and Handover Implementation Plan

**Goal:** Close the evidence path and make future tool additions follow clear boundaries.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-07-verification-design.md).
**Depends on:** Stages 01–05; stage 06 only for a selected mutation.
**Architecture:** Focused evidence aggregation, one integrated smoke, updated extension and operations documentation.

### Task 1: Assemble the claim ledger and missing affordances

**Files:** Create `tmp/ai/tool-runtime-verification/` evidence; update completion records in stage plans. Modify test helpers under `apps/ai/tests/` or `packages/ui/tests/` only where a claim lacks a direct signal.

**Interface:** Claim → owner → exact command/scenario → artifact/result → limitation. Sanitized user/workspace/run/workflow/call/operation correlation, never hook secrets.

- [ ] Reuse valid stage evidence and list only missing or invalidated claims.
- [ ] Record backing-service URLs as environment variable names, not credentials.
- [ ] Add narrowly scoped deterministic pause/failure hooks only when needed for a missing race or crash claim.
- [ ] Keep them test-only and document fixture isolation/reset; ask before adding a dependency or persistent diagnostic surface solely for verification.

### Task 2: Execute the focused regression matrix

**Files:** Existing/new tests in `apps/ai/tests/`, UI runner/action/approval tests, `packages/ui/tests/browser/`, `apps/web/tests/assistant-route.test.mjs` and `apps/web/tests/browser/assistant-routes.tsx`.

- [ ] Admission/accounting: one active run, duplicate prompt conflict, permission before billing, no additional debit on approval/result/reconnect, no uncertain automatic refund.
- [ ] Identity/input: reader/writer/delete-only, wrong initiator, cross-workspace/session/run, changed pending input, saved-history injection and remote-file rejection.
- [ ] Browser safety: open waits for sync, one execution, stop/revision fences, dispose/StrictMode and historical tool parts cannot execute.
- [ ] Review: Stop preserves already-applied proposals, Accept/Discard remains explicit, collaborator Yjs changes survive Discard, Commit remains separate.
- [ ] Durability: restart while waiting/running, app/runtime binding failure, cancellation races, deleted workspace/session and late callbacks.
- [ ] Conditional mutation: reuse stage 06 real owning-service retry/response-loss evidence; mark not applicable if no tool selected.
- [ ] Run `nx test ai`, `nx test packages/ui`, `node --test apps/web/tests/assistant-route.test.mjs`.
- [ ] Provide `AI_TEST_REDIS_URL` and `AI_TEST_POSTGRES_URL` for applicable real-store suites plus the selected isolated World setup; inspect skipped counts.
- [ ] Run `nx run-many -t typecheck,lint -p ai,packages/ui,web`, required `nx lint <project> --fix`, `nx build ai` and `nx build web`; include API/proto/owning-service checks only where changed.

### Task 3: Run the real browser fixture and live authenticated smoke

**Files:** Use `packages/ui/tests/browser/{run.mjs,vite.config.mts}` and current documented browser setup; persist profiles/results under `tmp/ai/`. Update `docs/ai/ASSISTANT_NOTE_EDITING.md` with reproducible setup and observed limits.

**Interfaces:** Existing deterministic fixture and actual authenticated product route; stage 01/05 transport/runtime configuration.

- [ ] Read current fixture commands before execution; start its configured server and real browser, not an invented test target.
- [ ] Run the deterministic BlockNote/Yjs scenarios and capture assertions.
- [ ] Use an isolated development workspace and two authorized actors for the live stack; do not mutate user notes.
- [ ] Verify gateway identity, unauthorized target rejection, Hocuspocus sync, review and separate Commit through authoritative reload.
- [ ] Verify reconnect/worker restart and explicit Stop through the built runtime topology.
- [ ] Check native approval with a controlled fixture or authorized selected tool; never expose a test mutation to production.
- [ ] If credentials/services/browser are unavailable, report the exact missing boundary and leave the live-smoke exit unchecked.

### Task 4: Update extension and operations documentation

**Files:** Modify `apps/ai/{AGENTS.md,HOW_TO_ADD_TOOLS.md}`, `api/ai/README.md`, `docs/ai/ASSISTANT_NOTE_EDITING.md`, relevant pages under `docs/src/services/ai/` and the existing AI deploy/runbook pages discovered during implementation.

**Interfaces:** Three separate extension recipes: backend tool, browser action, approval presenter. Versioned deployment/run/recovery instructions.

- [ ] Document concrete file locations, trusted context, registration, authorization and exact result contracts.
- [ ] Explain native approval versus Accept/Discard versus Commit.
- [ ] Document Workflow/step serialization and configuration boundaries; no Nest DI or secrets in persisted arguments.
- [ ] Document operation identity/remote idempotency requirements and the blocked status of unselected mutations.
- [ ] Update endpoint/transport, disconnect/reconnect, cancellation/deadline and history-only behavior.
- [ ] Document private callbacks, explicit migration ordering, readiness/shutdown, worker drain, backup/restore/retention and rollback fencing.
- [ ] Check links; run docs build only if rendered structure changes, not for these internal plan-content additions alone.

### Task 5: Close gates honestly

**Files:** Update this plan, preceding stage records and the [index](2026-12-14-ai-tool-runtime.md).

- [ ] Record each applicable claim as established, limited or refuted with exact evidence.
- [ ] Identify skipped/not-run tests and unresolved operator decisions separately from failures.
- [ ] Verify old routes/task state authority are actually removed, not just unused in one happy-path test.
- [ ] Confirm no new product mutation was added without selection.
- [ ] Record rollout go/no-go, owner and remaining risk; do not conflate local verification with production rollout.

## Verification budget / exit

Stage 07 implementer owns evidence assembly and integrated usability, not a rerun of every unchanged stage proof. Repeat a stage only after relevant code/version/topology changes or failed integration contradicts it. Exit requires documented truthful coverage, green applicable repository checks and a passed live smoke—or an explicit limited/no-go release decision if that boundary remains unverified.
