# Assistant workspace tree tool

**Status:** Steps 1–5 authorized and implemented; applicable local checks passed.
Live gRPC/database verification remains outstanding as recorded below.
**Design specification:** [Workspace tree design](../specs/2026-12-22-assistant-workspace-tree-design.md).
**Sequence:** Phase 1 of 2; complete before the
[move-note implementation](./2026-12-22-assistant-move-note.md).

## Execution checklist

The linked specification owns behavior and trade-offs. The sections below give
the implementation detail; complete these tasks in order:

- [x] 1. Add the tree RPC contract and generate Go/TypeScript code.
- [x] 2. Implement the note gRPC handler using the existing application query;
      verify root workspace/trash checks with focused service tests.
- [x] 3. Add the AI adapter and assistant-only `getWorkspaceTree` factory with
      deterministic response trimming and explicit depth/truncation metadata.
- [x] 4. Register the tool, saved-transcript input validation and UI label;
      prove existing approval and editor behavior remains intact.
- [x] 5. Run the verification section and update service documentation; record
      actual results and infrastructure limitations before marking complete.

## Goal and agreed trade-off

Let the workspace assistant inspect the existing note/folder hierarchy as the
first step toward a future move-note feature. This change is read-only: it does
not move items, add a sidebar preview, or alter browser-tool continuation.

Use the existing `GetWorkspaceTree` application query and its read model. Expose
it through an internal note-service gRPC method; do not call the public REST
endpoint from the AI service. The user explicitly accepted that the existing
query may fetch a large tree. Do not add a new paginated query in this task.
Depth and response limits reduce what is returned, **not** a guarantee of bounded
database work, gRPC payload size, or memory use.

## Proposed contract

- Add `GetWorkspaceTree` to `proto/note/note.proto`. Its request carries the
  authenticated user ID, server-resolved workspace ID, optional root folder ID,
  and a depth. Its response maps the existing folder tree: folder ID, name,
  optional icon, child folders and notes; each note has its ID and name.
- The assistant tool is named `getWorkspaceTree`. It accepts an optional
  `rootFolderId` and a depth from 1 to 3, defaulting to 2. Omitted root means the
  active workspace root. Explain the existing query's depth semantics in the
  tool description; a depth limit means the response is not the entire tree.
- Do not accept a model-supplied workspace or user ID. Never include trashed
  items. Use the current assistant server-tool approval policy.
- Limit the model-facing result to 500 folder/note nodes and report `truncated`
  when nodes were omitted. This is a response safeguard after retrieval, not
  pagination or a database limit. A truncated response must not be described as
  a complete tree. The assistant may request a smaller subtree or depth.
- Names and IDs are data, not instructions. Return no note contents.

## Implementation steps

1. **Note-service safety and contract**
   - Define the RPC and messages in `proto/note/note.proto` and generate code
     with `nx gen proto`; do not edit generated files by hand.
   - In `internal/note/controller/grpc/`, validate inputs, call the existing
     `app.GetWorkspaceTree` query with the user and workspace, `IncludeTrashed`
     false, and map the resulting tree to the protobuf response. Follow existing
     gRPC error handling.
   - Before returning a requested subtree, ensure its root folder belongs to the
     requested workspace and is not trashed. The current read model resolves a
     root by ID without an obvious workspace check; do not assume the workspace
     permission check establishes folder ownership. Enforce this at the note
     service boundary using existing folder data, and handle missing, trashed,
     and foreign roots without leaking their contents.
   - Keep the existing REST tree contract and valid-request behavior unchanged.
     The shared root ownership check also rejects foreign-root REST requests.

2. **Assistant integration**
   - Add the gRPC adapter to `apps/ai/src/note/note.service.ts`, following its
     existing timeout and error handling.
   - Add the tool under `apps/ai/src/ai/tools/`, using the existing execution
     wrapper to recheck current workspace access. Register it only in
     `assistant-tools.ts`, not the editor tool set.
   - Apply the node cap deterministically while preserving ancestor structure
     and indicate truncation. Preserve IDs so a later request can select a
     subtree. Do not silently claim the result is complete.
   - Update the saved-transcript allowlist/input validation and assistant UI tool
     label; retain the existing native approval and render-only history rules.

3. **Documentation**
   - Update `apps/ai/HOW_TO_ADD_TOOLS.md` and the relevant AI service
     documentation with the tool, access checks, depth/truncation semantics, and
     accepted unbounded-query trade-off. Do not document a move capability yet.

## Verification

- Note-service tests: root and nested subtree, depth, non-trashed results,
  duplicate names/IDs, user without workspace read access, missing root, trashed
  root, and root from another workspace. Verify that the gRPC path invokes the
  existing query and does not reveal foreign tree data.
- Assistant tests: trusted user/workspace forwarding, approval before execution,
  access revocation, bounded output and explicit truncation, abort/error handling,
  saved-history rendering, and unchanged editor tool availability.
- Run applicable proto generation, note and AI tests and lint, plus AI/UI
  typechecks and UI tests for the label/history change. Report any infrastructure
  tests that cannot run; do not substitute mocked tests for database evidence.
- Check that no new public endpoint, dependency, database migration, move action,
  or browser continuation was introduced.

## Known limitation

Even a shallow tree can contain a very large number of direct children. The
existing query may allocate and transmit them before the model-facing cap is
applied, and may fail due to timeouts or message-size limits. This plan accepts
that risk; pagination or a bounded database query would be a separate decision.
The returned hierarchy is a point-in-time read and must not be treated as
authorization or proof that a later move remains valid.

## Steps 1–2 delivery evidence

- Added `NoteService.GetWorkspaceTree` with caller/workspace identity, optional
  root ID and depth 1–3. Generated Go, TypeScript and protobuf reference docs
  through `nx gen proto`.
- The new handler delegates to the existing authorized application query,
  excludes trash and maps the existing tree; no new database query or pagination.
- Added the workspace guard after the existing non-trashed root lookup, before
  descendant/note queries. This closes foreign-root reads on the shared path;
  legitimate REST behavior and its public contract remain unchanged.
- Focused gRPC, application and read-model tests were run during implementation,
  then removed at the user's request. No new test files are retained.
- Passed: `nx gen proto`, `nx lint proto`, `nx lint note --fix`,
  `nx typecheck packages/pb`, and
  `go test ./internal/note/... ./cmd/note/...`.
- The PostgreSQL fixture test was skipped without `NOTE_TEST_POSTGRES_URL` and
  subsequently removed with the other new tests. Actual database behavior was
  not verified. No database was started or real workspace data modified.
- At that delivery boundary, no AI adapter or model-facing node cap was present.

## Step 3 delivery evidence

- Added `NoteService.getWorkspaceTree` using the generated internal RPC and the
  existing five-second timeout. A missing response root is an error, not an empty tree.
- Added the unregistered `get-workspace-tree.ts` factory. It uses the existing
  permission/error wrapper and forwards only the trusted user/workspace plus the
  validated optional root and depth (1–3, default 2).
- The response includes `workspaceId`, `rootFolderId`, `depth`, `nodeLimit`,
  `nodeCount`, `truncated`, and `root`. The 500-node cap includes the root.
  Traversal is depth-first, child folders before notes; siblings sort by name,
  then ID, using locale-independent comparisons. Trimming retains ancestors and
  does not mutate the RPC response.
- Passed AI typecheck, existing AI tests and AI lint. Ad hoc checks also passed
  schema/default validation, trusted context forwarding, execution-wrapper use,
  deterministic ordering, the exact cap boundary, truncation, ancestor
  preservation and source immutability. No new test files were retained.
- Logs: `tmp/ai/workspace-tree-step3-{checks,lint,focused}.log`.
- No live gRPC/database integration was exercised. The accepted unbounded-fetch
  limitation remains. Registration, saved-history support, the UI label and move
  functionality are not part of this step.

## Steps 4–5 delivery evidence

- Registered `getWorkspaceTree` in the assistant-only factory. It inherits the
  existing native approval policy; the editor tool set remains unchanged.
- Added its strict root/depth input validation to the saved-transcript allowlist.
  The existing sanitizer retains safe results/approval state; pending history
  remains display-only and does not restore a continuation credential.
- Added **Read workspace tree** to the existing assistant tool card labels. No
  tree viewer, sidebar preview or move action was added.
- Extended existing tests (no new test files) to cover deny/approve, no RPC before
  approval, trusted user/workspace/default-depth forwarding, completed model
  history, and unchanged editor tool availability.
- Passed `nx run-many -t typecheck,test -p ai,packages/ui,web`: AI 167 passed,
  UI 57 passed; 36 Redis/PostgreSQL-dependent cases skipped.
- Passed AI/UI lint with `--fix`, `go test ./internal/note/... ./cmd/note/...`,
  and `git diff --check`. Proto generation/lint and generated-package typechecking
  already passed in steps 1–2; those contracts were not changed here.
- Logs: `tmp/ai/workspace-tree-final-{checks,lint,go-tests}.log`.
- Updated the AI tool guide, agent guidance and service documentation with depth,
  truncation, non-pagination behavior and the accepted unbounded-fetch trade-off.
  No documentation structure changed, so the docs build was not required.
- No live model, gRPC server or database fixture was exercised in this delivery.
  No infrastructure was started or real workspace data changed. This completes
  the tree implementation, not the separately planned move-note feature.
