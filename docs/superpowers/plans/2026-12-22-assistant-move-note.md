# Assistant move-note browser tool

**Status:** Implemented and activated. The local lifecycle matrix and connected
frontend/backend verification pass. Live gateway/note mutation authorization and
Redis/PostgreSQL checks remain outstanding, as recorded below.
**Design specification:** [Move-note design](../specs/2026-12-22-assistant-move-note-design.md).
**Sequence:** Phase 2 of 2, after tree discovery.

## Ordered implementation tasks

The linked specification owns the behavior and state transitions. This document
owns implementation order and evidence. Do not mark tasks complete from design
review alone.

### 1. Backend client-tool contract

- [x] Add the explicit `moveNote` input and result schemas in the assistant tool
      and continuation contracts. Update OpenAPI source/generated artifacts if
      needed, never generated files directly.
- [x] In `apps/ai/src/ai/assistant-stream.ts`, validate note/destination scope
      before exposing the call; accept exactly one move call and reject mixed
      move/editor/approval batches before issuing a ticket.
- [x] In `assistant-results.ts`, validate strict output and exact pending-call
      identity. Separate editor-only note/document-state requirements from the
      move branch without weakening them.
- [x] Extend saved-transcript sanitization and UI labels without making history
      executable. Test malformed inputs/results, scope, one-use claims and the
      unchanged editor and approval paths.

### 2. Workspace preview owner

- [x] Introduce the smallest shared workspace-scoped preview state connecting
      runner, `workspace-sidebar.tsx` and `tree-view.tsx`. Inspect their mounting
      boundary before selecting the provider location; do not use global state
      that survives workspace changes.
- [x] Resolve current note/source/destination labels and identity from trusted
      workspace data. Reject unavailable targets and avoid same-folder requests.
- [x] Add visible preview/highlights and keyboard-accessible Confirm/Decline.
      Preview does not mutate the real tree. Tokens stay private to the runner.

### 3. Existing runner and mutation integration

- [x] Extend `assistant-protocol.ts` result types and
      `assistant-transport.ts`'s explicit continuation whitelist.
- [x] Add a distinct move branch to `assistant-runner.ts` before its editor-only
      session/bridge requirement. Keep the same Chat and manual continuation.
- [x] On Confirm, use the existing authenticated move mutation with exactly one
      note and no folders. Prevent repeated submissions and refresh authoritative
      tree state on success. On Decline, skip mutation.
- [x] Report the native tool output and send the existing continuation body
      without editor/document data. Reuse the original task and resource limits.

### 4. Lifecycle and failure behavior

- [x] Wire Stop, timeout, unmount and workspace change to invalidate pending
      proposals/callbacks. Do not claim an in-flight mutation was rolled back.
- [x] Handle definite failure, uncertain response, and move success followed by
      failed refresh/continuation separately. A refresh failure does not turn a
      known successful move into a failed mutation or trigger a retry.
- [x] Ensure saved messages never restore confirmation controls or tickets.

### 5. Verification and delivery

- [x] Run the local matrix below, including real rendered sidebar interactions and
      existing editor regression coverage. Live-service gaps are recorded below.
- [x] Update AI service/tool documentation and record actual checks and any
      missing live-service evidence in this plan.

## Activation and lifecycle — final delivery

This delivery supersedes the historical staged/disabled descriptions below.

| Gap found                                                             | Resolution                                                                                                                                                                                                                     | Evidence                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Turning on the staged opt-in would remove normal open-editor behavior | User approved an initial move/open choice. Both inputs are withheld through batch validation and persistence. Document operations are unavailable in this initial choice; moves are unavailable after an editor target exists. | Stream matrix, connected test, existing editor regression  |
| Metadata approval could not lead to a move in a later segment         | Approval resumption exposes the same safe initial choice when writable and without a target. Approval/browser mixtures in one pending batch still fail closed.                                                                 | Connected real Chat → transport → parsers → AiService test |
| Unmount/workspace change left a confirmation waiter unresolved        | Provider cleanup rejects the waiter and clears its active ownership.                                                                                                                                                           | Rendered lifecycle fixture                                 |
| Stale confirmation/dismiss/cleanup could affect a newer preview       | Choices compare the active proposal object; scoped cleanup compares the initiating input. First decision wins.                                                                                                                 | Rendered lifecycle fixture                                 |
| Stop during an in-flight request left a visible preview               | Abort closes it immediately. Late completion cannot clear a replacement or emit a successful tool result.                                                                                                                      | Handler and rendered lifecycle fixtures                    |
| An uncertain move response did not refresh authoritative data         | Attempt tree refresh, show actual error plus uncertainty, terminate without success/decline or retry. Failed refresh is reported, not swallowed.                                                                               | Handler and real sidebar fixture                           |
| History, refresh failure and continuation loss needed final checks    | Saved moves remain display-only; a known move stays successful through refresh failure and stays applied through continuation failure.                                                                                         | Real sidebar/history fixture and editor regression         |

Verification:

- AI/UI/web typechecks and existing suites pass: AI 169 and UI 63 tests;
  36 infrastructure-dependent Redis/PostgreSQL tests are skipped.
- AI/UI lint passes. No API/protobuf contract changed in this final delivery;
  previous generated contracts are reused.
- 42 focused backend contract/stream/result/history checks, seven browser-handler
  checks and four connected frontend/backend checks pass. Connected checks cover
  confirm/decline with stateless and saved-session binding, native metadata approval
  before move, strict transport/parser bodies, trusted scope checks, one credit,
  original deadline/step budget and rejection of a reused continuation.
- Rendered browser fixtures pass 13 sidebar/runner/history cases and eight
  lifecycle cases. Existing real BlockNote/Yjs Accept/Discard/editor continuation
  regression also passes. Temporary fixtures remain only in ignored `tmp/ai`;
  no new retained test files or dependencies.
- Logs: `tmp/ai/move-complete-{checks,lint,focused,handler,browser,editor-regression}.log`,
  `tmp/ai/move-connected-results.log`, `tmp/ai/move-lifecycle-browser.log`.

Remaining evidence gaps, not additional implementation stages:

- Connected tests use real frontend/backend code but replace model, note RPC,
  accounting, task storage and session persistence with controlled test doubles.
  They are not a live end-to-end deployment test.
- No live gateway authentication, note mutation authorization/cross-workspace
  integration, Redis atomic-claim or PostgreSQL persistence check was performed.
  No actual workspace notes were moved.
- There is still no atomic mutation/continuation transaction or mutation idempotency
  key. A failed request is treated conservatively as uncertain; Stop cannot promise
  rollback, and successful mutation followed by failed continuation remains applied.

### Stage 5 final rerun

Reverified the committed implementation on 2026-12-23; no runtime changes were
needed. AI/UI/web typechecks and suites pass (AI 169, UI 63), and AI/UI lint passes.
The 42 focused backend checks, seven handler checks and four connected checks
also pass. Rendered sidebar, lifecycle and existing editor regression fixtures
all pass again. The 36 Redis/PostgreSQL-dependent tests remain skipped; the live
service limitations above are unchanged.

Logs: `tmp/ai/move-delivery-{checks,lint,focused,handler,connected,browser,lifecycle,editor}.log`.

## Stage 3, explicit frontend handlers and continuation — delivery

- Added `lib/assistant-tools/edit-note.ts` around the existing editor session and
  BlockNote bridge. Initial editing, streamed operations, continuation, review and
  Accept/Discard keep their existing implementation and the same Chat.
- Added `lib/assistant-tools/move-note.ts` with strict arguments and an explicit
  preview → decision → mutation → result flow. The runner uses an explicit move
  branch before its editor branch, rejects mixed pending operations, reports the
  native output and sends the existing continuation itself. Tickets never enter
  the preview context or handler.
- `useAssistantMoveTool` supplies the current workspace preview, the existing
  authenticated move mutation (one note, zero folders, no retries), and shared tree
  invalidation/refetch. Decline skips mutation. The continuation whitelist excludes
  editor context and client history from move requests.
- The shared preview waiter observes the runner's abort signal and clears after
  completion/failure. Confirmation alone is not reported as a completed move.
  Known mutation success survives a failed refresh: show the actual refresh error
  without repeating the mutation. Mutation/continuation failures are not retried.
- Verification: UI/web typechecks and 63 UI tests pass, including six new cases
  in the existing transport test file for move whitelisting/session binding and
  rejection of editor/move mixtures before HTTP. UI lint and diff checks pass.
  Seven ignored focused tests cover the handler's strict arguments,
  decline, success, refresh failure, uncertain mutation and cancellation boundaries.
- An ignored rendered browser fixture mounts the real sidebar, shared context,
  assistant hook/runner/transport and generated mutation against deterministic HTTP
  responses. It verifies confirmation once, decline, exact continuation body,
  no editor requirement, authoritative refresh, Stop during waiting, mixed-call
  rejection, refresh failure after success, uncertain mutation, and successful
  mutation followed by continuation failure without retry or rollback claims.
  The existing real BlockNote/editor browser regression also passes.
- Evidence: `tmp/ai/move-stage3-{checks,lint,focused,browser,editor-regression}.log`.
  No live gateway, note service, database or actual workspace mutation was used.
  No new retained test files or dependencies. Stages 4–5 and backend activation
  remain uncompleted; these targeted checks do not establish the full lifecycle matrix.

## Stage 2, shared preview owner — delivery

- Added `packages/ui/src/contexts/move-preview-context.tsx`: one proposal with
  note/destination IDs, the active workspace ID, and stable show/clear actions.
  Incoming proposals are copied as IDs only; no task ticket or credentials are stored.
- Mounted it in the existing `WorkspaceContentWrapper`, which already surrounds
  both sidebar and page content in the Next.js workspace layout. Its workspace-ID
  key resets the preview on workspace changes; unrelated rerenders preserve it.
- At this step, the state hook was available for future sidebar and runner
  integration; label resolution was added in the next step below. Confirm/Decline
  controls and mutations are not wired. Normal requests still do not expose `moveNote`.
- UI/web typechecks and existing tests pass (57 UI tests); UI lint passes.
  An ignored rendered-browser fixture verifies sibling sharing, ID-only copying,
  independent provider isolation, same-workspace persistence, workspace reset,
  no stale restore when returning, and clearing. No live backend or move was used.
- Evidence: `tmp/ai/move-preview-owner-{checks,lint,browser}.log`; the temporary
  browser fixture and profile remain under ignored `tmp/ai`. Test servers were stopped.

## Stage 2, current workspace data resolution — delivery

- Added `packages/ui/src/lib/resolve-move-preview.ts`. It indexes the returned tree,
  resolves the note and its actual containing folder, and resolves the destination
  by ID. Names come from workspace data. Both folder identities include full
  root-to-folder paths with IDs so duplicate names remain distinguishable.
- Added `packages/ui/src/hooks/use-move-preview-details.ts`. It uses the existing
  workspace-scoped tree query with no subtree/depth filter and no trashed items.
  Without a proposal it stays idle and initiates no read. Active reads refresh on
  mount/enable; loading/paused reads and errors do not yield a ready preview.
  It shares the tree cache, does not carry placeholder data across query keys,
  and exposes fetch errors instead of silently falling back to cached success.
- Missing IDs mean unresolved in the returned snapshot, not proven deletion.
  Same-folder proposals are unavailable. A ready result is advisory snapshot
  resolution, not a reservation, authorization or guarantee of later validity;
  the future mutation endpoint must still recheck current rights and ownership.
- UI/web typechecks and existing tests pass (57 UI tests); UI lint and whitespace
  checks pass. An ignored rendered-browser fixture covers trusted labels, actual
  source identity, duplicate-name paths, root destination, unchanged input tree,
  idle/loading/error states, same-folder and missing targets, cached-data refresh,
  workspace isolation and no stale proposal restoration.
- Evidence: `tmp/ai/move-preview-details-{checks,lint,browser}.log`. Verification
  used deterministic HTTP responses, not live note services. No retained test
  files, preview controls, runner wiring, mutations or tool activation were added.

## Stage 2, sidebar preview and choices — delivery

Tree request failures now report the actual normalized error through the existing
alert provider, once per failure rather than on every render. Missing targets and
same-folder proposals remain inline validation states. Confirmation stays disabled
for either kind of unavailable state. Follow-up verification passed UI/web
typechecks, 57 UI tests, UI lint and five rendered browser checks covering actual
error messages, duplicate suppression, refresh failures and validation behavior.

- Added `components/move-preview.tsx` inside the existing sidebar `TreeView`,
  including loading/error/unresolved states. Confirm is enabled only for resolved
  moves; Decline remains available while details are unavailable.
- Shows trusted note identity and full source/destination paths plus IDs. The tree
  expands both ancestor paths and marks the existing note and destination with
  text labels and semantic-color highlights. It does not relocate tree items,
  change selection, navigate, or optimistically mutate cached data.
- Native, focusable Confirm/Decline buttons record one local decision in the
  workspace preview owner, replacing controls with explicit feedback. A new
  proposal resets the choice; dismissal/workspace changes clear it. Confirmation
  explicitly states execution is not connected. No callbacks, tickets, mutations
  or assistant runner integration were introduced.
- UI/web typechecks and existing tests pass (57 UI tests); UI lint and whitespace
  checks pass. An ignored rendered-browser fixture mounts the real `TreeView` and
  verifies paths/IDs, automatic expansion, highlights, button focusability, local
  choices, invalid-target confirmation blocking, root destination, workspace reset,
  GET-only requests and unchanged authoritative data.
- Evidence: `tmp/ai/move-preview-controls-{checks,lint,browser}.log`. The fixture uses
  deterministic responses, not live backend services. No retained tests were added.
  Stages 3–5 remain unimplemented; `moveNote` is still disabled for normal requests.

## Scope and prerequisite

Allow the assistant to propose moving **one note** to one folder in the current
workspace. The user reviews the proposed move in the sidebar and explicitly
confirms or declines it. The browser calls the existing move endpoint only after
confirmation. This is a client tool, not an additional server-tool approval gate.

First implement and verify [workspace tree discovery](./2026-12-22-assistant-workspace-tree.md).
The tree helps the model identify candidates; it is not authorization or a
guarantee that a later move is still valid. Folder moves, batches, cross-workspace
moves, and changes to editor Accept/Discard/Commit are outside this plan.

## Intended flow

1. The model uses the tree tool to find the note and destination, then calls
   `moveNote` with `{ noteId, destinationFolderId }`. Both are UUIDs; the tool
   accepts no workspace ID or model-provided display names.
2. The backend records the exact browser call as pending using the existing task,
   continuation ticket and `data-assistant-continuation` event. It does not move
   anything. Reject unsupported mixed batches rather than accidentally sending a
   move through the editor or approval flow.
3. The existing `AssistantRunner` receives the pending call. A shared,
   workspace-scoped preview state connects the runner and sidebar `TreeView`;
   it contains the proposal and UI state, **not** the continuation token.
   Resolve labels from current trusted workspace data, show the note, its current
   folder and the destination, and highlight the proposed location without
   changing the actual tree. If current data cannot establish those details,
   show an error and do not enable confirmation.
4. On **Confirm**, submit one request through the existing authenticated
   `moveWorkspaceItems` client:

   ```text
   POST /note/workspaces/{activeWorkspaceId}/move-items
   { noteIds: [noteId], folderIds: [], destinationFolderId }
   ```

   The note service remains the authority for current permissions, item
   ownership and validity. Disable repeated confirmation while the request is
   in flight. Do not optimistically present the move as completed.

5. On a successful response, refresh the authoritative workspace tree and update
   the same Chat's tool output to `{ status: 'moved' }`. On **Decline**, make no
   move request and use `{ status: 'declined' }`. Submit the result with the
   existing `/ai/assistant/continue` ticket and let the model continue the same
   task. The move branch does not create an editor, call the BlockNote bridge,
   or send document state.
6. On a definite move failure, show the error and do not report success. On an
   ambiguous network failure or Stop after submission, the move may already have
   happened: do not automatically retry or assert cancellation rolled it back.
   Refresh the tree when possible and tell the user to verify the outcome.
   A later continuation failure likewise does not undo a successful move.

## Integration changes

- **Backend:** Define the client-only tool and its input schema; expose it only
  where the current user can propose a move. Extend `assistant-stream.ts` to
  validate and retain its exact pending call, and `assistant-results.ts` to
  validate the matching call ID, tool name and strict `moved`/`declined` output.
  Keep the existing one-use ticket, owner/workspace/session checks, deadline,
  step budget, saved-history sanitization and failure handling. A browser result
  is a client report, not proof to the backend that a move occurred.
- **Runner and transport:** Extend the existing result types and transport's
  explicit continuation body. Dispatch `moveNote` separately from editor calls;
  use the existing Chat and runner, with no extra runner or new continuation
  endpoint. Preserve the browser-only editing path. Do not persist a live ticket
  in sidebar state or saved history.
- **Sidebar:** Connect `packages/ui/src/components/workspace-sidebar.tsx` and
  `tree-view.tsx` to the workspace-scoped preview state. The existing tree's
  `useMoveWorkspaceItemsMutation` demonstrates the mutation and request shape;
  coordinate authoritative refresh after the assistant move rather than
  relying on the existing drag-and-drop optimistic local update.
- **Lifecycle:** Stop, deadline, workspace change and unmount close a pending
  preview and prevent a not-yet-started mutation. Once the HTTP request starts,
  cancellation cannot guarantee that the server did not apply it. Invalidate
  stale preview callbacks so a late confirmation cannot start a second request.
- **Contracts:** Extend the existing continuation result schema and generated
  API artifacts if its public contract needs a new tool variant; change the
  OpenAPI source first and run the repository generator. Keep request bodies
  explicit and reject extra fields. No new public move endpoint is planned.
- **Docs:** Document the move proposal, confirmation, failure uncertainty and
  distinction from editor review/Commit.

## Verification

- Backend tests: only one move call per supported batch; exact input/result and
  pending-call matching; malformed, foreign, expired and reused tickets; saved
  history; unchanged editor-only and approval flows.
- Runner/transport tests: no request before confirmation, decline sends no move,
  exactly one move on repeated clicks, continuation after each known outcome,
  no editor/BlockNote dependency, Stop/deadline/unmount, workspace change, failed
  or uncertain request, and successful move followed by failed continuation.
- Rendered browser test: source/destination preview, keyboard-accessible
  Confirm/Decline, no actual tree change before confirmation, refresh after
  success, and no active action restored from historical messages.
- Exercise the existing note endpoint's authorization and cross-workspace
  rejection with the appropriate service integration tests. Run affected
  AI/UI/note tests, typechecks, lint and generation as applicable; identify
  infrastructure-dependent checks that were not run.

## Security and limitations

The continuation proves ownership of the assistant task, not that a client
actually performed the move. The actual mutation is authorized independently by
the existing note service. The current move endpoint does not provide an
idempotency key or an atomic guarantee tying the move to assistant continuation;
do not claim exactly-once execution or automatic rollback.

## Stage 1, first two checkboxes — delivery

- Added strict `moveNote` input (`noteId`, `destinationFolderId`) and output
  (`status: moved | declined`) schemas and the client-only tool definition.
  Added the explicit move-result variant to the continuation schema and OpenAPI;
  generated artifacts were produced by `nx gen api`, not edited manually.
  The parser rejects move results mixed with other results or editor context.
  Follow-up requested by the user: editor results are also explicit, strict
  request variants (`openNoteForEditing` → `{noteId, ready: true}`,
  `applyDocumentOperations` → `{status: ok}`), matching the existing application
  validation. Their shared runtime schemas are reused by `assistant-results.ts`.
  Malformed editor outputs now fail request parsing before a task token is claimed;
  retained pending-call/owner/target validation is still required afterward.

- Added `authorizeMoveTarget`: check live read/write permission, fetch the
  non-trashed note through the user-aware RPC, verify its active workspace, then
  resolve the destination through `GetWorkspaceTree(rootFolderId, depth: 1)`.
  The existing note-service root guard rejects foreign/trashed/missing folders.
  Reject a known same-folder move and check cancellation before returning.
  Destination lookup inherits the tree RPC's accepted potentially large fetch.
- The stream has an internal `authorizeMove` opt-in. No normal service entry
  point supplies it yet, so existing clients cannot receive a move proposal.
  When enabled later, that callback must use the trusted authorization helper.
- An enabled move segment does not advertise editor tools and rejects unsolicited
  editor calls before streaming their input. Move input fragments are hidden;
  even authorized complete move input is held until the entire pending batch
  is checked. Multiple moves or mixed move/approval calls fail without a token
  or exposed move input. Supported single moves are retained before their input
  and the existing continuation token are published.
- This prevents streamed editor execution before a late batch rejection, rather
  than relying only on checking pending calls after editor deltas were delivered.
  Existing editor-only and approval-only paths remain unchanged.
- Passed: API generation, API/AI lint, AI/UI/web typechecks and existing tests
  (AI 167, UI 57; 36 infrastructure-dependent cases skipped). Eleven ad hoc
  checks passed strict schemas, trusted scope, revoked/missing/foreign/same-folder
  targets, cancellation, supported single moves, duplicate/mixed calls in either
  order, and disabled/unauthorized exposure. No new test files are retained
  outside the ignored `tmp/ai` verification workspace.
- Logs: `tmp/ai/move-stage1-first2-{codegen,lint,checks,focused}.log`.
- No live gRPC/database/model/browser mutation was exercised. No move was
  performed. This initial delivery covered only contract/stream handling;
  the later authorized result-application step is recorded below.

## Stage 1, result application — delivery

- `applyAssistantResults` now uses an explicit tool-name `switch`, with private
  `applyOpenNoteForEditingResult`, `applyDocumentOperationsResult` and
  `applyMoveNoteResult` handlers in the same file. Shared identity/count/duplicate
  and pending-message checks run before dispatch; unknown tools fail closed.
- Editor handlers retain the target-note and strict output checks. Move accepts
  only one pending call, matching retained note/destination inputs, and strict
  `moved`/`declined` output, without editor context. A prior editor target does not
  require a move result to submit editor metadata.
- Results update a cloned transcript only. Neither success nor decline performs
  a move, proves that a mutation occurred, or changes the task deadline/step budget.
  Token claiming and live authorization remain in their existing service flow.
- AI typecheck/tests and lint pass: 167 tests passed; 36 Redis/PostgreSQL cases
  skipped without configured infrastructure. Ignored focused fixtures pass 35
  cases across stream/contracts/result handling, including malformed/mismatched
  moves, mixed calls, unchanged retained messages and editor metadata handling.
  Logs: `tmp/ai/move-results-{checks,lint,focused}.log`.
- No new retained test files, API changes or frontend changes. Normal requests
  still do not enable the move tool; history sanitization and browser integration
  remain later steps.

## Stage 1, saved history — delivery

- Added `moveNote` to the existing persistence allowlist, without a new sanitizer
  branch. Completed model-history records reuse `moveNoteInputSchema`; unresolved
  moves remain display-only and are excluded from model context.
- Added the assistant display label `Move note`. No confirmation controls, task
  tickets, preview state or mutation handlers are restored from history.
- AI/UI/web typechecks and tests pass (AI 167, UI 57); 36 Redis/PostgreSQL cases
  remain skipped without configured infrastructure. AI/UI lint passes. Ignored
  focused fixtures pass 42 cases across contracts, streams, results and history,
  including credential/event removal, malformed inputs, pending records,
  completed moved/declined records and unchanged editor-history exclusions.
  Logs: `tmp/ai/move-history-{checks,lint,focused}.log`.
- No new retained test files or live service/mutation checks. Move activation and
  stages 2–5 remain deferred.
