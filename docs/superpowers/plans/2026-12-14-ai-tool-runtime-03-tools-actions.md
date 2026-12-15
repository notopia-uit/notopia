# AI Tool Runtime 03 — Tools and Client Actions Implementation Plan

**Goal:** Make backend tools and browser actions independently maintainable.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-03-tools-actions-design.md).
**Depends on:** Stage 02 responsibilities and stage 01 selected SDK.
**Architecture:** Explicit typed composition, not autodiscovery or a plugin framework.

**Status:** Tasks 1–4 completed 2026-12-15 under separate authorization. SDK 6,
Redis orchestration, request contracts and tool outputs remain unchanged. Stage 01
remains no-go; no approval/Workflow rollout or Stage 04 implementation is implied.

### Task 1: Extract individual backend tools

**Files:** Create `tool-context.ts`, `tool-execution.ts`, `create-tools.ts`, `browser/open-note-for-editing.ts` and the five individual read files listed in the spec under `apps/ai/src/ai/tools/`; modify `custom-tools.ts`, `open-note.ts`, `assistant-stream.ts` and service consumers.

**Interfaces:** One factory per existing tool, trusted `ToolContext`, shared execution guard, explicit assistant/editor tool composition.

- [x] Read `apps/ai/HOW_TO_ADD_TOOLS.md`; inventory current names, schemas, descriptions and outputs before moving code.
- [x] Extract `searchNotes`, `getNote`, `getNoteWorkspace`, `readIndexedNoteContent` and `listWorkspaces` into individual read files.
- [x] Extract the inline `openNoteForEditing` definition from `assistant-stream.ts`; retain live write authorization and pending-target binding.
- [x] Share only actual common access/abort/error handling; leave action-specific checks visible.
- [x] Replace the old custom-tools aggregate implementation with explicit composition; remove obsolete files only after updating all imports.
- [x] Preserve general-chat/editor tool visibility and automatic tool selection.

### Task 2: Define and extract application-owned browser actions

**Files:** Create `packages/ui/src/lib/assistant/actions/{client-action,execute-client-actions,open-note-for-editing}.ts`; move or adapt `assistant-runner.ts` to `assistant/runner.ts`.

**Interfaces:** Handler context includes current owner/run, exact call, abort signal, revision fence, editor session and correlated output submission. It never accepts a model actor/workspace as authority.

- [x] Extract open-note input parsing, session opening/synchronization and result construction from the runner.
- [x] Implement a small typed dispatcher; reserve each call once before asynchronous execution and fence completion after stop/dispose.
- [x] Reject duplicate tool-call IDs, unexpected names, stale runs and malformed input.
- [x] Dispatch only live application action parts. Do not scan saved history as a work queue.
- [x] Leave lifecycle, stream coordination and terminal review transitions in the runner, not individual tool branches.

### Task 3: Isolate editor bridge without replacing it

**Files:** Move/adapt `assistant-ai.ts` → `assistant/editor/blocknote-bridge.ts`, `assistant-session.ts` → `assistant/editor/editor-session.ts`, `assistant-protocol.ts` → `assistant/protocol.ts`, `assistant-transport.ts` → `assistant/transport.ts`; update hooks, components, tests and package exports.

**Interfaces:** Supported BlockNote request/executor/review APIs selected in stage 01; editor session open/sync/cancel/close; bridge prepare/review/accept/reject.

- [x] Keep `applyDocumentOperations` delegated to BlockNote; do not register a second implementation.
- [x] Preserve abort and revision guards around every operation.
- [x] Preserve continuation replay protection, including the existing temporary placeholder strategy unless an equivalent supported approach is proven.
- [x] Preserve StrictMode activate/dispose, target switching and stop/Accept/Discard behavior.
- [x] Verify import consumers before removing old paths; use temporary re-exports only with a tracked removal.

### Task 4: Prove extraction parity

**Files:** Create focused `apps/ai/tests/tools.spec.ts` and UI dispatcher tests following existing test conventions; adapt runner and browser fixtures under `packages/ui/tests/`.

- [x] Test workspace mismatch/trash filtering after search hits and revoked access before read/open execution.
- [x] Test open-note waits for synchronization, executes once and does not submit after stop or run replacement.
- [x] Test saved pending tool parts remain display-only.
- [x] Run real BlockNote/Yjs fixture for stop and collaborator-safe Discard; do not substitute a mocked bridge for this claim.
- [x] Run `nx test ai`, `nx test packages/ui` and affected-project typecheck/lint.

## Verification budget / exit

Stage 03 implementer owns behavior-preserving extraction. Focus new tests on moved boundaries; reuse existing stream/admission/billing evidence if those implementations did not change. Exit requires no tool-specific execution logic in the runner, individual backend/action files, and the real editor regression passing.

## Implementation and evidence

- `tools/create-tools.ts` composes four scoped reads, with a separate general-chat
  composition adding `listWorkspaces`. Schemas, descriptions, live checks and indexed
  content semantics were moved without changing their contracts. The former aggregate
  was removed after consumer migration.
- The application action handler owns input validation, synchronized opening and exact
  output construction. The dispatcher reserves IDs synchronously and rejects duplicates,
  unknown pending actions and multiple targets. It explicitly leaves document operations
  to BlockNote. The runner binds the continuation to its current task/session/run,
  excludes pre-existing response IDs and fences completion by abort and active task identity.
- The editor bridge/session moved without replacing execution/review logic. Temporary
  continuation placeholders, per-operation revision guards and fork-based review remain.
  All source consumers moved to the new paths; no temporary compatibility re-exports
  or new public package exports were needed.

| Claim                              | Evidence and limits                                                                                                                                                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tool visibility/live access parity | New `apps/ai/tests/tools.spec.ts` plus existing access and stream suites cover discovery visibility, live search filtering, workspace mismatch, revoked access and abort-before-I/O.                                                                                       |
| Exact once-per-live-call dispatch  | `assistant/actions/execute-client-actions.spec.ts` covers synchronous reservation, duplicate rejection, sync waits, stop/replacement during sync and replacement during bridge preparation. This is browser dispatch fencing, not exactly-once backend mutation execution. |
| History never executes             | Runner tests reject saved response reuse even with a fresh continuation, and mismatched run bindings. Existing history/browser fixtures retain zero hydration writes.                                                                                                      |
| Actual editor safety               | Real BlockNote/Yjs Firefox fixture passed Stop, Accept/Discard and preservation of concurrent collaborator edits. It also exercises StrictMode and unsaved entry. It is controlled transport, not authenticated live provider/Commit evidence.                             |
| Build/import closure               | AI production build and web build passed after moves; AI/UI/web typechecks and AI/UI lint passed.                                                                                                                                                                          |

Fresh suites: **125 AI tests passed, 36 infrastructure-dependent tests skipped**;
**60 UI tests passed**. Skips are not passes. No storage/accounting implementation
changed, so earlier storage evidence is not rerun or relabeled as fresh evidence.
Logs: `tmp/ai/stage03-{tests,typecheck,lint,build-ai,build-web}.log`.
The first browser attempt hit a transient dynamic-import failure while Vite optimized;
the rerun passed without product changes, recorded in `stage03-browser-retry.log`.
The final registration-driven dispatcher was rechecked with the 60-test UI suite,
UI typecheck/lint and the real-editor browser fixture (`stage03-ui-final-*.log`,
`stage03-browser-final.log`). Owned Vite/Firefox processes were stopped afterward.
The bridge's collaborator-safe review claim rests on that real-editor run, not the
mocked action tests. No API generation was needed because contracts did not change.

### Authorized composition/readability follow-up

Moved the scoped read helper to `tools/workspace-note.ts` and renamed the editing
guard file to `tools/authorize-editing-target.ts`. Neither opens an editor.
`createAssistantTools` now composes the complete assistant tool set before streaming;
the stream no longer accepts `canEdit` or registers tools itself. Document tools
require write capability and an established target. Only the explicit
`applyDocumentOperations` entry is converted/assigned; unsupported names are rejected
instead of allowing a generic merge to replace server/browser tools. The existing
schema type assertion is confined to this conversion boundary, not treated as validation.
Live target authorization and browser execution remain unchanged.

Follow-up verification: 127 AI tests passed, 36 infrastructure-dependent tests skipped;
AI typecheck, lint and production build passed. Composition tests cover viewer,
before-open and target-bound states plus conflicting/unrecognized tool names.
Logs: `tmp/ai/tool-composition-{tests,typecheck,lint,build}.log`.
No UI implementation changed; the earlier editor/browser evidence remains applicable.
