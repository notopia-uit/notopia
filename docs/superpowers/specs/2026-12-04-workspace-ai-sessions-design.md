# Shared Workspace AI Sessions

Status: product direction and permission policy approved; implementation not started.

## Goal and approved scope

Persist workspace assistant conversations so workspace members can discover, reopen,
and contribute to shared history across browsers. The user approved workspace-wide
visibility and the following permission policy:

| Operation                        | Required authority                                  |
| -------------------------------- | --------------------------------------------------- |
| List sessions and read history   | Workspace item read                                 |
| Create, send a prompt, rename    | Workspace item write                                |
| Delete a session                 | Workspace item delete                               |
| Continue or cancel an active run | Initiating user, with applicable live access checks |

Use `GetUserWorkspaceItemPermissions` over authorization gRPC, including its existing
`can_read`, `can_write`, and `can_delete` fields. Session creation does not grant its
creator special ownership permissions.

Conversation contents, including quoted note excerpts, are shared workspace content.
Explain that visibility near the composer. Removing a member prevents future reads;
it does not retract content already seen or stored by other members.

## Existing system and service ownership

- `apps/ai` currently has no PostgreSQL database or Kafka consumer. `POST /ai` serves
  both stateless BlockNote requests and workspace assistant tasks.
- `packages/ui/src/hooks/use-assistant-chat.ts` creates one in-memory Chat per
  workspace. `AssistantRunner` coordinates the browser editor and tool continuations.
- Redis stores quota, deduplication, leases, and bounded assistant tasks. It is not
  the durable conversation store.
- `apps/document` uses PostgreSQL, explicit TypeORM entities/migrations,
  `synchronize: false`, a CLI datasource, and a separately packaged migration runner.

AI owns conversations and runs in its own database with its own credentials.
Document continues owning collaborative note content and revisions; note owns note
and workspace metadata; authorization owns access; billing owns entitlements.
External workspace, note, and user IDs are references, not cross-database foreign keys.
Internal service calls remain gRPC, never another service's public REST API.

## Chosen architecture and alternatives

Use PostgreSQL/TypeORM for durable sessions, messages, and execution summaries.
Retain Redis for existing accounting and one-shot continuation machinery.

Rejected alternatives:

- Browser/local storage: cannot supply shared history, cross-device recovery, or
  authoritative authorization.
- Redis-only history: couples durable product data to transient execution lifecycle.
- Storing chat in document service/Yjs: mixes service ownership and risks treating
  restored tool parts as executable collaborative state.

Keep three identities distinct: durable conversation ID, generation/run ID, and
browser-local editor session ID. Restore messages as display data, never by replaying
historical editing calls.

## Database

All timestamps use `timestamptz`; IDs use UUIDs except opaque AI SDK message IDs.
Status and role values use named application constants plus database constraints.

### `ai_sessions`

- `id`, `workspaceId`, `title`, `createdBy`.
- `createdAt`, `updatedAt`, `lastActivityAt`, integer `version`.
- Index `(workspaceId, lastActivityAt DESC, id DESC)` for stable cursor pagination.
- Deterministic bounded title from the first prompt; manual rename supported.
  No extra title-generation model call or credit debit.
- Version protects stale renames. Session deletion is hard deletion.

### `ai_messages`

- Internal row ID, `sessionId` FK with cascade deletion, opaque `messageId`,
  increasing per-session `sequence`, `role`, nullable user `authorId`.
- `parts` JSONB, `schemaVersion`, nullable `runId`, `createdAt`, `updatedAt`.
- Unique `(sessionId, sequence)` and `(sessionId, messageId)`.
- `runId` references a run in the same session; enforce this relationship in the
  schema or transaction, not by trusting input.
- User IDs come from gateway authentication, never request-supplied attribution.

Store validated UI-message parts so attachments and tool outcomes can render.
Persist bounded, allowlisted display/model context, not Redis tokens, credentials,
raw errors, or full browser document-state snapshots. Do not create an additional
search index or send conversation data to Meilisearch.

### `ai_runs`

- `id`, `sessionId` FK with cascade deletion, `requestedBy`, `promptMessageId`.
- `status`: `running`, `awaiting-client`, `completed`, `cancelled`, `failed`,
  `interrupted`.
- Optional `targetNoteId`, `leaseExpiresAt`, integer `revision`, `startedAt`,
  nullable `finishedAt`, nullable safe `errorCode`.
- Unique `(sessionId, promptMessageId)` for accepted prompt identity.
- Partial unique index on `sessionId` for `running` and `awaiting-client` statuses.
- `promptMessageId` identifies the prompt without requiring a circular insert-time
  FK between messages and runs.

Allocate sequences and admit a run under a short session row lock. Never keep that
transaction open while calling authorization, billing, Redis, or the model.
Terminal updates and transcript upserts must check run revision/state so delayed
workers cannot overwrite cancellation or a newer run.

## Generation and consistency

1. Authenticate, resolve path workspace, and verify current write permission.
2. Check session belongs to that workspace; reject conflicting body/header context.
3. In a short transaction, reconcile an expired active run, reject an existing live
   run with 409, and persist the new user message and run.
4. Apply existing throttle, billing, and Redis reservation logic. A rejected
   admission terminates the persisted run with a safe error; it does not start
   generation or leave the conversation permanently locked.
5. Load authoritative database history and append only the accepted prompt.
   Clients cannot replace earlier messages, authors, tool outputs, or run owners.
6. Validate tool/custom-data parts before model conversion. Derive bounded model
   context separately from full persisted history; exclude unresolved interrupted
   tool calls rather than pretending they succeeded.
7. Persist assistant parts at handoffs, terminal outcomes, and bounded checkpoints.
   Do not write once per token. Persist a handoff before exposing its continuation.
8. Finalize run state and release execution/accounting leases. Do not send a
   successful terminal outcome until the durable terminal write succeeds.

PostgreSQL and Redis cannot share a transaction. Implement explicit failure paths:
failed reservation closes the DB run; failed DB writes abort generation and
invalidate the task where possible; uncertain post-start accounting is not refunded.
If cleanup cannot be written, the run remains leased until expiry/reconciliation.
Never blindly retry a started generation or claim exactly-once model execution.
Existing duplicate prompt IDs return conflict; a deliberate retry uses a new ID.
Continuation streams do not incur another monthly debit.

Bind the Redis task to workspace, initiating user, durable session, and durable run.
Continuation/cancellation must match that binding and the recorded expected tools.
Other workspace members can read results but cannot claim an editing continuation.
Preserve the fixed task deadline and cumulative model-step budget.

An active run blocks another prompt in the same conversation across replicas.
Return safe active-run metadata for the UI, never continuation tokens.
For the initial release, explicit deletion during a live run returns 409: delete
permission is not permission to cancel somebody else's task.

## Interruptions and collaborative editing

Preserve current disconnect cancellation; do not introduce background generation
implicitly. Persist available partial output and mark the run cancelled/interrupted
as appropriate. Recover stale runs using lease/deadline checks on access plus a
bounded periodic reconciliation job that is safe across replicas.

History recovery does not mean stream resumption. Refresh or another member opening
the conversation cannot restore a browser's pending BlockNote review or execute its
historical tools. Show interrupted execution clearly.

Within the initiating browser, preserve the current authenticated/synced editor,
fork-based Accept/Discard, collaborator-edit preservation, and separate Commit.
Tool completion means execution output, not proof of Accept or Commit. Do not claim
that a saved tool result proves document changes were committed.

Before switching sessions, deleting, or navigating away through app controls:
require Accept/Discard for unresolved suggestions, and explicit Stop before leaving
an active run. A late callback from the old session must not mutate the new session.
Browser refresh/crash has no durable review recovery guarantee in this release.

## API and contracts

Create `api/ai/` following `api/AGENTS.md`; register bundling, joining, Scalar, and
code generation. Generate the CRUD client into `@notopia-uit/api-gen`; add an AI
NestJS server codegen target/package following the document surface.

Proposed routes:

```text
GET    /ai/workspaces/{workspaceId}/sessions
POST   /ai/workspaces/{workspaceId}/sessions
GET    /ai/workspaces/{workspaceId}/sessions/{sessionId}
PATCH  /ai/workspaces/{workspaceId}/sessions/{sessionId}
DELETE /ai/workspaces/{workspaceId}/sessions/{sessionId}
GET    /ai/workspaces/{workspaceId}/sessions/{sessionId}/messages
POST   /ai/workspaces/{workspaceId}/sessions/{sessionId}/messages
```

Use cursor pagination for both history lists, bounded page sizes, versioned rename,
and consistent normalized errors. Unknown or cross-workspace session IDs return 404
after the workspace authorization check; authorization outages fail closed.

The new message endpoint streams AI SDK v6 SSE and accepts the new user message,
not a client transcript. Keep `POST /ai` compatible for stateless BlockNote requests.
Document session-aware continue/cancel variants on the existing task route and
validate durable binding server-side. Use a specialized AI SDK transport for SSE;
ordinary CRUD calls use generated React Query helpers, not handwritten fetch code.

## Frontend responsibilities

`packages/ui`:

- Shared session list, New conversation, title/rename/delete UI, author attribution,
  empty/loading/error states, and active/interrupted run indicators.
- Reuse installed AI Elements conversation/message/prompt components and shadcn
  controls, semantic Tailwind tokens, and existing error normalization.
- A session-keyed Chat/controller, generated query hooks, and persisted message
  hydration that never dispatches historical tools.
- Desktop history/conversation/optional editor layout; mobile history sheet and
  focused conversation/editor views. Keep keyboard access, visible focus, labels,
  and usable touch targets.
- Refresh on focus; bounded polling while viewing another user's active run.
  No cross-member live-token broadcast in the initial scope.
- Scope query keys to workspace/session and clear protected cached state on account
  changes or lost access. Background history refresh must not replace an actively
  streaming initiating user's Chat.

`apps/web`:

- Keep `/workspace/[workspaceId]/assistant` as the session discovery/new-chat route.
- Add `/workspace/[workspaceId]/assistant/[sessionId]` for deep links and reloads.
- Supply authentication/configuration, routing callbacks, and error/not-found
  boundaries. Keep environment access out of `packages/ui`.
- Guard any server-side prefetch following `apps/web/AGENTS.md`.

## Operations and lifecycle

Add AI-owned PostgreSQL configuration, local Compose dependency, migration CLI
targets, compiled migration runner, and deployment migration wiring following
document service conventions. Keep secrets in ignored local files/encrypted
deployment secret management, never committed plain-text credentials.

Readiness checks PostgreSQL and Redis; liveness does not depend on either.
Use structured diagnostics with IDs/status, not conversation bodies or tokens.

Consume the existing `WorkspaceDeletedIntegrationEvent` from generated share types
using the established Kafka pattern. Idempotently remove sessions and invalidate
active tasks. Fence late writes against missing/deleted sessions; never recreate a
session during transcript upsert. Workspace deletion is an explicit lifecycle
exception to initiator-only user cancellation.

Backups, retention capacity, and deletion delivery are operational requirements.
Initial scope has manual session/workspace deletion, not automatic history expiry.
Keep generated contract changes in `api/`/`proto/`; no handwritten generated files.

## Verification and exclusions

Preferred evidence: isolated real PostgreSQL for constraints/migrations/races,
existing isolated Redis tests for continuation/accounting behavior, mock-model SSE
tests for persistence boundaries, and a deterministic two-user browser scenario for
shared history and safe editor lifecycle.

Excluded initially: private/shared toggles, public links, chat branching, editing old
prompts, automatic retry of interrupted generations, refresh-resumable editor review,
cross-member execution takeover, and live token broadcasting to all members.

Implementation checklist:
[workspace AI sessions plan](../plans/2026-12-04-workspace-ai-sessions.md).

Reference: [AI SDK v6 message persistence](https://ai-sdk.dev/v6/docs/ai-sdk-ui/chatbot-message-persistence).
Apply its server-authoritative history and validation guidance to this NestJS stream
pipeline; do not copy Next.js route examples or background-disconnect semantics.
