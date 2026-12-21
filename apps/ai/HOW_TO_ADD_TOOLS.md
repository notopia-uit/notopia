# AI tools

Each server tool lives in its own file under `src/ai/tools/`.
`custom-tools.ts` assembles them through `createCustomTools`, which receives authenticated
`userId`, the resolved billing `workspaceId`, service adapters, and the request abort signal.
Never accept the acting user or billing workspace from model arguments.

Existing tools:

| Tool                     | Data source                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `listWorkspaces`         | Authorization gRPC; general chat only                                                         |
| `openNoteForEditing`     | Assistant-only browser handoff; live note/workspace/write authorization before exposing input |
| `searchNotes`            | Workspace-filtered Meilisearch, followed by live note checks                                  |
| `getNote`                | User-aware note metadata gRPC; not document content                                           |
| `getNoteWorkspace`       | User-aware note gRPC; restricted to the active workspace                                      |
| `readIndexedNoteContent` | Last committed search content, at most 20,000 characters, marked potentially stale            |

Use `tool()` from `ai`, bounded Zod schemas and the existing execution wrapper, which rechecks
read permission and sanitizes failures. Return `null` for missing/trashed records. Check the
note's live workspace before returning content; search data alone is not authoritative.
To add a server tool, create its factory in a separate file, accept `ToolContext` from
`tool-context.ts`, and register it in `createCustomTools`. Shared execution and note checks
live in `tool-context.ts`; reuse them rather than duplicating authorization/error handling.
New data sources belong in top-level NestJS modules. Internal service calls use existing
gRPC contracts; adding a tool must not silently add dependencies on public REST endpoints.

Assistant assembly marks every exposed server tool `needsApproval: true`; leave the
shared factory's `execute` intact. The SDK executes it only after validated decisions
on `POST /ai/assistant/approval`. Editor generation uses the same factories without
this policy. `listWorkspaces` remains excluded from assistant tasks.

Approval requests suspend the existing task and emit `data-assistant-approval` with
the one-shot ticket and `approvalIds`. The decision body contains workspace/task IDs,
the ticket token, paired session/run IDs when applicable, and `decisions: [{ id,
approved }]`. Clients cannot supply replacement history or tool inputs. Match the
entire pending approval set before merging native `approval-responded` parts.
Browser tools still use `/assistant/continue`; they are not server approvals.

The AI service merges server tools with the allowlisted BlockNote client editing tool.
Only `applyDocumentOperations` definitions are accepted and only for users with write
permission. These operations execute in the browser. Reuse BlockNote's exported integration
rather than copying its internal implementation. Additional editor tools, live document reads,
workspace trees and graphs require separate integration work when suitable contracts exist.

Tool choice remains automatic. `NOTOPIA_AI_MAX_STEPS` bounds the server-side loop; all steps
within one accepted generation consume one credit. A tool failure must not expose raw gRPC,
Redis, search-provider or model-provider errors to the client/model. Log details server-side.
