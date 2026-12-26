# UI Package (`packages/ui`)

Shared React components and utilities for `@notopia-uit/ui`. Uses shadcn/ui + Tailwind CSS.

## Error Handling

### Components

| File | Export | Purpose |
|---|---|---|
| `components/error-boundary.tsx` | `ErrorBoundary` | Class-based React error boundary with retry. Props: `fallbackTitle`, `fallback` (render prop) Default UI shows error badge + retry button. |
| `components/not-found.tsx` | `NotFound` | Reusable 404 page. Props: `resource` (optional, e.g. "Note", "Workspace"). Shows 404 badge, title, message, and "Go Home" link. |
| `components/alert-container.tsx` | `AlertContainer` | Dismissible success and error feedback for workspace actions, composed from the shared shadcn Alert. |
| `components/error-button.tsx` | `ErrorButton` | 404 page with "Go Back Home" link button. |
| `hooks/query-error-fallback.tsx` | `QueryErrorFallback` | React Query error fallback with retry. Used in 6+ client components. |

### Utilities

| File | Export | Purpose |
|---|---|---|
| `lib/errors.ts` | `AppError` | Base error class extending `Error`. Properties: `code`, `moreInfo`, `statusCode`. |
| `lib/errors.ts` | `NoteServiceError` | Note service API error subclass. |
| `lib/errors.ts` | `DocumentServiceError` | Document service API error subclass. |
| `lib/errors.ts` | `UnauthorizedError` | 401 unauthorized error subclass. |
| `lib/errors.ts` | `NotFoundError` | 404 not found error subclass. |
| `lib/errors.ts` | `toAppError(err)` | Normalizes any caught value into typed `AppError`. |
| `lib/errors.ts` | `is404(err)` | Guard to detect 404 errors. |
| `lib/errors.ts` | `GeneratedError` | Interface matching codegen error shapes (`{ code, message, more_info? }`). |

### Architecture

```
Caught value (unknown)
    │
    ▼
toAppError(err)  ──→  AppError (typed)
    │                      │
    │              ┌───────┴───────┐
    │              │               │
    ▼              ▼               ▼
is404()       statusCode       code
check         switch           match
```

### Adding New Error Subclasses

1. Add the class to `lib/errors.ts` extending `AppError`
2. Update `toAppError()` to detect and instantiate it (match on status code or error shape)
3. Export from `lib/errors.ts` (already re-exported via `src/index.ts`)

### Pattern: Client Component Boundary Wrappers

Since Next.js App Router pages are server components, use this pattern to add error boundaries around client components:

```tsx
// my-component-boundary.tsx
'use client';

import { ErrorBoundary } from '@notopia-uit/ui/components/error-boundary';
import MyComponent from '@notopia-uit/ui/components/my-component';

export function MyComponentBoundary(props: Props) {
  return (
    <ErrorBoundary fallbackTitle="Component Error">
      <MyComponent {...props} />
    </ErrorBoundary>
  );
}
```

Then import the boundary wrapper in the server component page instead of the component directly.

### Avoid access process.env here

We will pass the from the consumer packages like `apps/web` as props. This is guarded by oxlint

## AI integration

`TreeView` renders move reviews inside the real sidebar tree. A synthetic preview
row appears under the proposed destination folder with inline Confirm/Decline
controls, while the source note stays in place and is marked as leaving. Both
paths stay expanded for the duration of the review, and the tree returns to the
user’s own expansion state afterward. `MovePreview` is a status-only row for
loading, failed, and decided previews; it never renders the review controls.
Confirm/Decline resolve the move handler's pending decision. Confirm calls the
existing authenticated single-note mutation; Decline does not mutate. Never label
confirmation as a completed move or store task credentials in this context.
Unresolved/loading/error previews cannot be confirmed. Backend activation uses
the existing writable assistant path, with live proposal scope checks.
Choice/dismiss callbacks must match the active proposal, and cleanup must match
the initiating input object. Unmount/workspace changes reject outstanding waiters.
Stop/deadline close the preview immediately even during an in-flight mutation;
they do not promise rollback. Refresh after uncertain mutation errors, report the
uncertainty and never retry or emit a success/decline result for it.

`AiProvider` (`contexts/ai-context.tsx`) receives the AI URL from the consuming app. Use
`useAiTransport({ workspaceId })` for workspace chat or `useAiTransport({ noteId })` for an
editor, including linked-note previews. Do not pass the AI URL through editor/schema/reference
props or infer a billing workspace from prompt text. The web workspace layout owns the provider.
Other consumers, such as the editor sandbox, must wrap AI-enabled editor previews too.

`lib/ai-transport.ts` shares authentication and HTTP error normalization between useChat and
BlockNote. Successful SSE responses pass through untouched. `EditorAiError` subscribes to the
BlockNote AI store to display specific errors beside the editor. Workspace chat can restore a
failed prompt and stop generation; resubmitting creates a new message ID, because the backend
rejects duplicate generation IDs. Keep chat/editor state scoped to its workspace/note.

`nx test packages/ui` verifies transport context, BlockNote tool-body merging, SSE preservation,
and readable HTTP errors. Commit actions remain separate from collaborative persistence:
committing updates the content available to search and the assistant.

Workspace note editing uses `useAssistantChat`, `AssistantRunner`, and one shared Chat.
`AssistantEditorSession` gates execution on an authenticated, initially synced Hocuspocus
room. The assistant transport sends server-issued continuation tokens and matching results,
never replacement history. `AssistantAiBridge` uses BlockNote's exported full-document
request/executor helpers and fork-based accept/reject; do not implement snapshot rollback.
Its guarded, delay-free executors prevent queued operations from running after Stop/review.
`lib/assistant-tools/edit-note.ts` wraps that existing bridge and editor-session flow;
`lib/assistant-tools/move-note.ts` owns preview/decision/mutation/result orchestration.
The runner dispatches with explicit move/editor branches and keeps tickets and
continuation submission private. `useAssistantMoveTool` injects the workspace preview,
existing mutation and authoritative tree refresh. Move continuations contain one
native result and no editor/document state. Never retry uncertain mutations; a
refresh failure after success is an alert, not a reason to repeat the move.
Backend-tool approvals use native tool parts and `addToolApprovalResponse` on that same
Chat. The runner keeps the task busy while collecting all choices, then sends one batch
through `/assistant/approval`; automatic sending stays disabled. Tickets stay private to
the live runner, never saved history. Stop/expiry/disposal disable controls and cancel.
Do not retry an uncertain decision submission or gate browser editing tools this way.
Resolve suggestions before another prompt or Commit. API/WebSocket URLs come from web props.
The deterministic real-editor browser fixture lives in `tests/browser/`; setup and evidence
limits are documented in `docs/ai/ASSISTANT_NOTE_EDITING.md`.

`AssistantSessionsView` is the reusable saved-conversation shell. Supply the authenticated
user ID and workspace item capabilities, document URLs, and optional initial session ID /
selection callback; web routing is owned by the consumer. Its query hook uses generated
CRUD helpers with cache keys scoped to API origin, workspace, session and viewer. Polling
and focus refresh pause during local generation/review; losing access clears the scoped
cache. A missing individual session does not revoke access to the whole workspace.

Saved messages hydrate a session-keyed Chat as display data only. Never restore live task
events, continuation tickets or editor metadata from history. Only fresh task events bind
continuation/cancellation to a session and run. New requests send one new prompt, not
replacement history. Session switching offers Stop and Accept/Discard before disposing the
old runner; accepting still does not Commit. History readers cannot send/rename/create,
and delete capability is independent of write. An active remote run locks the composer
without granting another browser cancellation or continuation rights.

`WorkspaceContentWrapper` mounts `MovePreviewProvider` above the workspace sidebar
and assistant, keyed by workspace ID. `useMovePreview` exposes proposal IDs and
show/clear actions only; never place continuation tickets or credentials there.
The preview owner holds no execution credentials; its decision waiter is invoked
only by a live runner, never by saved history. This does not activate the backend tool.
`TreeView` adds the preview row to the destination folder only while a proposal is
ready and undecided; it is excluded from search, drag-and-drop, rename, and context
menus. `useMovePreviewDetails` reads the existing workspace-tree query only when a proposal
exists and resolves labels, source/destination IDs and full folder paths through
`lib/resolve-move-preview.ts`. Loading/failed reads, unresolved IDs and same-folder
proposals are not ready. These are snapshot-based preview checks, not authorization;
the eventual move endpoint must recheck current access and ownership.
