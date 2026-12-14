# AI Tool Runtime 03 — Tools and Client Actions Implementation Plan

**Goal:** Make backend tools and browser actions independently maintainable.
**Spec:** [Design](../specs/2026-12-14-ai-tool-runtime-03-tools-actions-design.md).
**Depends on:** Stage 02 responsibilities and stage 01 selected SDK.
**Architecture:** Explicit typed composition, not autodiscovery or a plugin framework.

### Task 1: Extract individual backend tools

**Files:** Create `tool-context.ts`, `tool-execution.ts`, `create-tools.ts`, `browser/open-note-for-editing.ts` and the five individual read files listed in the spec under `apps/ai/src/ai/tools/`; modify `custom-tools.ts`, `open-note.ts`, `assistant-stream.ts` and service consumers.

**Interfaces:** One factory per existing tool, trusted `ToolContext`, shared execution guard, explicit assistant/editor tool composition.

- [ ] Read `apps/ai/HOW_TO_ADD_TOOLS.md`; inventory current names, schemas, descriptions and outputs before moving code.
- [ ] Extract `searchNotes`, `getNote`, `getNoteWorkspace`, `readIndexedNoteContent` and `listWorkspaces` into individual read files.
- [ ] Extract the inline `openNoteForEditing` definition from `assistant-stream.ts`; retain live write authorization and pending-target binding.
- [ ] Share only actual common access/abort/error handling; leave action-specific checks visible.
- [ ] Replace the old custom-tools aggregate implementation with explicit composition; remove obsolete files only after updating all imports.
- [ ] Preserve general-chat/editor tool visibility and automatic tool selection.

### Task 2: Define and extract application-owned browser actions

**Files:** Create `packages/ui/src/lib/assistant/actions/{client-action,execute-client-actions,open-note-for-editing}.ts`; move or adapt `assistant-runner.ts` to `assistant/runner.ts`.

**Interfaces:** Handler context includes current owner/run, exact call, abort signal, revision fence, editor session and correlated output submission. It never accepts a model actor/workspace as authority.

- [ ] Extract open-note input parsing, session opening/synchronization and result construction from the runner.
- [ ] Implement a small typed dispatcher; reserve each call once before asynchronous execution and fence completion after stop/dispose.
- [ ] Reject duplicate tool-call IDs, unexpected names, stale runs and malformed input.
- [ ] Dispatch only live application action parts. Do not scan saved history as a work queue.
- [ ] Leave lifecycle, stream coordination and terminal review transitions in the runner, not individual tool branches.

### Task 3: Isolate editor bridge without replacing it

**Files:** Move/adapt `assistant-ai.ts` → `assistant/editor/blocknote-bridge.ts`, `assistant-session.ts` → `assistant/editor/editor-session.ts`, `assistant-protocol.ts` → `assistant/protocol.ts`, `assistant-transport.ts` → `assistant/transport.ts`; update hooks, components, tests and package exports.

**Interfaces:** Supported BlockNote request/executor/review APIs selected in stage 01; editor session open/sync/cancel/close; bridge prepare/review/accept/reject.

- [ ] Keep `applyDocumentOperations` delegated to BlockNote; do not register a second implementation.
- [ ] Preserve abort and revision guards around every operation.
- [ ] Preserve continuation replay protection, including the existing temporary placeholder strategy unless an equivalent supported approach is proven.
- [ ] Preserve StrictMode activate/dispose, target switching and stop/Accept/Discard behavior.
- [ ] Verify import consumers before removing old paths; use temporary re-exports only with a tracked removal.

### Task 4: Prove extraction parity

**Files:** Create focused `apps/ai/tests/tools.spec.ts` and UI dispatcher tests following existing test conventions; adapt runner and browser fixtures under `packages/ui/tests/`.

- [ ] Test workspace mismatch/trash filtering after search hits and revoked access before read/open execution.
- [ ] Test open-note waits for synchronization, executes once and does not submit after stop or run replacement.
- [ ] Test saved pending tool parts remain display-only.
- [ ] Run real BlockNote/Yjs fixture for stop and collaborator-safe Discard; do not substitute a mocked bridge for this claim.
- [ ] Run `nx test ai`, `nx test packages/ui` and affected-project typecheck/lint.

## Verification budget / exit

Stage 03 implementer owns behavior-preserving extraction. Focus new tests on moved boundaries; reuse existing stream/admission/billing evidence if those implementations did not change. Exit requires no tool-specific execution logic in the runner, individual backend/action files, and the real editor regression passing.
