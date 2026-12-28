# Web App (`apps/web`)

Next.js 16 App Router. The main user-facing application.

The landing page header and workspace account menu share `useLogout`: end the
Notopia session before navigating to `/api/auth/logout` for Authentik sign-out.

The public `/pricing` page compares prices and workspace limits from `/billing/plans`.
Workspace owners manage purchases in workspace billing settings.

## Page metadata

The root layout provides the Notopia title template and default description. Public
pages have content-specific descriptions; sign-in and workspace routes are noindex.
Workspace titles include the workspace name when available. Note and assistant titles
also follow client-side renames and conversation changes, with generic fallbacks when
names cannot be loaded.

## Shared assistant routes

- `/workspace/[workspaceId]/assistant` discovers shared conversations;
  `/assistant/[sessionId]` opens saved history. The persistent assistant layout owns
  authentication, workspace membership and service URL props, not a web AI proxy.
- Use the gateway token subject for assistant author/cache identity. Role-derived UI
  capabilities are hints only; AI rechecks actual permissions for every operation.
- Keep the assistant mounted across conversation URL changes. Its navigation guard must
  resolve generation and Accept/Discard before leaving. Workspace sidebar/search navigation
  uses `useAssistantNavigation`; browser traversal and same-origin links use the shared guard.
- Reload restores saved messages, never a live continuation token or editor proposal.
- Route tests: `node --test apps/web/tests/assistant-route.test.mjs`. The browser fixture in
  `tests/browser/` exercises the real boundary/UI with deterministic HTTP data and a simulated
  Next navigation adapter; it does not replace authenticated deployed-route testing.

## Next.js cache and Kubernetes

There is no explicit ISR or revalidation configuration. Workspace pages render dynamically;
React Query caching is separate from Next.js ISR. The web chart mounts an ephemeral writable
`.next/cache`, not `.next/server`. When adding ISR, revalidation, image optimization, or other
runtime cache writes, review and test writable paths and multi-replica cache behavior with the
web Helm chart and the built image. A successful chart render does not verify runtime writes.

## Error Handling

### Route Segments

| Segment | `error.tsx` | `not-found.tsx` | Notes |
|---|---|---|---|
| `app/` (root) | `error.tsx` | `not-found.tsx` | Root fallback |
| `app/` (global) | `global-error.tsx` | — | Catches errors outside root layout |
| `(workspace)/` | — | `not-found.tsx` | Workspace group |
| `(workspace)/workspace/` | pre-existing `error.tsx` | — | Workspace list |
| `(workspace)/workspace/[workspaceId]/` | `error.tsx` | `not-found.tsx` | Workspace detail |
| `(auth)/signin/` | — | — | Uses auth provider error handling |
| `(marketing)/` | — | — | Static pages, low risk |

### Component-Level Boundaries

Complex client components are wrapped with `ErrorBoundary` via thin `'use client'` wrapper files:

| Component | Page | Wrapper |
|---|---|---|
| `GraphView` | `workspace/[workspaceId]/graph/page.tsx` | `graph-view-boundary.tsx` |
| `Editor` | `workspace/[workspaceId]/note/[noteId]/page.tsx` | `editor-boundary.tsx` |
| `LocalNoteGraphView` | `workspace/[workspaceId]/note/[noteId]/graph/page.tsx` | `note-graph-view-boundary.tsx` |

**Pattern**: Server component pages import a client boundary wrapper instead of the component directly. The wrapper renders `<ErrorBoundary fallbackTitle="..."><Component /></ErrorBoundary>`.

### Server-Side Prefetching

All `queryClient.prefetchQuery()` calls are wrapped with `try/catch → notFound()`. This includes:
- `workspace/[workspaceId]/layout.tsx` (workspace + tree prefetch)
- `workspace/[workspaceId]/page.tsx`
- `workspace/page.tsx`
- `workspace/[workspaceId]/graph/page.tsx`

**Never leave `Promise.all` prefetch calls unprotected** — a rejected promise will crash the layout with no error UI.

### Auth Token

`lib/get-access-token.ts` calls `notFound()` instead of throwing when the token is missing. This triggers the nearest `not-found.tsx` boundary rather than crashing.

### Adding New Routes

When adding a new route segment:
1. Add `not-found.tsx` if the route has dynamic params
2. Add `error.tsx` if the segment does heavy data fetching or renders complex client components
3. Wrap complex client components with the `ErrorBoundary` pattern (create a `*-boundary.tsx` wrapper)
4. Wrap `prefetchQuery` calls with `try/catch → notFound()`

### Imports

- `ErrorBoundary` → `@notopia-uit/ui/components/error-boundary`
- `AppError`, `toAppError`, `is404` → `@notopia-uit/ui` (re-exported from `lib/errors`)
- `NotFound` → `@notopia-uit/ui/components/not-found`
