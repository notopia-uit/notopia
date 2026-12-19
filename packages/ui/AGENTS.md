# UI Package (`packages/ui`)

Shared React components and utilities for `@notopia-uit/ui`. Uses shadcn/ui + Tailwind CSS.

## Error Handling

### Components

| File | Export | Purpose |
|---|---|---|
| `components/error-boundary.tsx` | `ErrorBoundary` | Class-based React error boundary with retry. Props: `fallbackTitle`, `fallback` (render prop) Default UI shows error badge + retry button. |
| `components/not-found.tsx` | `NotFound` | Reusable 404 page. Props: `resource` (optional, e.g. "Note", "Workspace"). Shows 404 badge, title, message, and "Go Home" link. |
| `components/error-alert.tsx` | `ErrorAlert` | Static destructive alert box for inline error display. |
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

`AiProvider` (`contexts/ai-context.tsx`) receives the AI URL from the consuming app. Use
`useAiTransport({ workspaceId })` for workspace chat or `useAiTransport({ noteId })` for an
editor, including linked-note previews. Do not pass the AI URL through editor/schema/reference
props or infer a billing workspace from prompt text. The web workspace layout owns the provider.
Other consumers, such as the editor sandbox, must wrap AI-enabled editor previews too.

`lib/ai-transport.ts` shares authentication and HTTP error normalization between useChat and
BlockNote. Editor generation uses `/ai/editor/generations` with only editor context,
messages and tool definitions. Successful SSE responses pass through untouched. `EditorAiError` subscribes to the
BlockNote AI store to display specific errors beside the editor. Workspace chat can restore a
failed prompt and stop generation; resubmitting creates a new message ID, because the backend
rejects duplicate generation IDs. Keep chat/editor state scoped to its workspace/note.

`nx test packages/ui` verifies transport context, BlockNote tool-body merging, SSE preservation,
and readable HTTP errors. Commit actions remain separate from collaborative persistence:
committing updates the content available to search and the assistant.

Workspace note editing uses `useAssistantChat`, `AssistantRunner`, and one shared Chat.
The runner/protocol/transport live under `lib/assistant/`. Application-owned actions
live in `assistant/actions/`, with a small explicit dispatcher; the runner coordinates
lifecycle rather than parsing tool inputs. Reserve call IDs before awaiting execution,
check abort/run fencing before output, and never dispatch saved history. The editor
session and unchanged BlockNote request/executor/review integration live under
`assistant/editor/`. BlockNote alone executes `applyDocumentOperations`.
`AssistantEditorSession` gates execution on an authenticated, initially synced Hocuspocus
room. The assistant transport sends the trusted session/run binding and exact results,
never replacement history. New prompts use session `/runs`; results and cancellation
use the server-issued session/run binding. Session CRUD and cancellation use generated
JSON helpers; streams use the typed AI transport. Unsaved entry lazily creates one
session before the first prompt, deduplicates concurrent creation and reuses it;
no session creation belongs in render or mount effects. Stop during creation must
not admit a run afterward. `AssistantAiBridge` uses BlockNote's exported full-document
request/executor helpers and fork-based accept/reject; do not implement snapshot rollback.
Its guarded, delay-free executors prevent queued operations from running after Stop/review.
Resolve suggestions before another prompt or Commit. API/WebSocket URLs come from web props.
The deterministic real-editor browser fixture lives in `tests/browser/`; setup and evidence
limits are documented in `docs/ai/ASSISTANT_NOTE_EDITING.md`.

Native backend approval uses the same Chat and `/runs` transport. Only a fresh
server task plus bounded `data-assistant-approval` preview can enter the runner's
`awaiting-approval` phase. The native completion predicate is fenced by that live
coordinator; it does not auto-submit browser outputs or saved history. The transport
extracts one matching native decision into `{ runId, taskId, approvalId, approved }`,
never tool input/history. `approvals/approval-response.ts` validates the exact native
part; `approval-continuation.ts` owns one automatic segment's completion and prevents
resubmission unless its tool state is resolved. Keep the original task/deadline busy
through waiting/deciding and subsequent browser/approval handoffs. Explicit Stop aborts
both waiting and automatic requests. Do not review proposals until the whole run
settles. `AssistantApproval` renders bounded plain-text previews and exact JSON arguments;
its only decision callback is the native Chat response, never a new fetch path.
Controls require the live message/approval binding, complete preview and unexpired
deadline. Historical cards are display-only, including after write permission changes.
Approve/Deny must not accept, discard or commit editor proposals.
The generic card is not an action-specific semantic mutation preview. Before adding
a real sensitive tool, review its target/effect presentation separately; never infer
safe approval from truncated arguments or arbitrary model markup.
Request preparation must settle on its SDK AbortSignal even if auth is stalled;
keep the pre-fetch abort guard so late preparation never admits work after Stop.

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

Workflow is the sole backend execution authority. The retained result `token`
field is compatibility text, not a browser credential; private hook handles never
reach this package. `dispose()` fences local queued actions and discards the fork
but does not cancel the durable server run. HTTP/network disconnect enters a
disconnected state: block new prompts and retain explicit Stop. The original
deadline continues on the server. Editor generation remains request-bound.

Do not reconnect SDK tool streams. `reconnectToStream()` returns null. Authorized
saved-history polling is a display-only reconnect adapter; the optional backend
status/events endpoints also produce replacement snapshots, never Chat input.
Reload cannot restore a fork, execute a pending call, or gain approval rights.
