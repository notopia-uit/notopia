# AI tools

Tools have individual factory files under `src/ai/tools/reads/` and
`src/ai/tools/browser/`. `tool-context.ts` carries authenticated
`userId`, the resolved billing `workspaceId`, service adapters, and the request abort signal.
Never accept the acting user or billing workspace from model arguments.

Register read factories explicitly in `create-tools.ts`. `createReadTools` supplies
assistant/editor reads; `createGeneralChatTools` additionally exposes workspace discovery.
`createAssistantTools` composes the complete assistant tool set: reads, the browser-only
open-note definition for writers, and only `applyDocumentOperations` once a target exists.
It rejects unsupported client tool names rather than allowing them to overwrite server
tools. The stream consumes this tool set unchanged and authorizes targets before exposing
pending calls.

Existing tools:

| Tool                     | Data source                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `listWorkspaces`         | Authorization gRPC; general chat only                                                         |
| `openNoteForEditing`     | Assistant-only browser handoff; live note/workspace/write authorization before exposing input |
| `searchNotes`            | Workspace-filtered Meilisearch, followed by live note checks                                  |
| `getNote`                | User-aware note metadata gRPC; not document content                                           |
| `getNoteWorkspace`       | User-aware note gRPC; restricted to the active workspace                                      |
| `readIndexedNoteContent` | Last committed search content, at most 20,000 characters, marked potentially stale            |

Use `tool()` from `ai`, bounded Zod schemas and `executeTool` from `tool-execution.ts`, which rechecks
read permission and sanitizes failures. Return `null` for missing/trashed records. Check the
note's live workspace before returning content; search data alone is not authoritative.
`workspace-note.ts` owns the shared scoped read lookup. `authorize-editing-target.ts`
owns write permission, live target validation and the one-note-per-task constraint;
it does not open the browser editor.
New data sources belong in top-level NestJS modules. Internal service calls use existing
gRPC contracts; adding a tool must not silently add dependencies on public REST endpoints.

The AI service merges server tools with the allowlisted BlockNote client editing tool.
Only `applyDocumentOperations` definitions are accepted and only for users with write
permission. These operations execute in the browser. Reuse BlockNote's exported integration
rather than copying its internal implementation. Additional editor tools, live document reads,
workspace trees and graphs require separate integration work when suitable contracts exist.

Tool choice remains automatic. `NOTOPIA_AI_MAX_STEPS` bounds the server-side loop; all steps
within one accepted generation consume one credit. A tool failure must not expose raw gRPC,
Redis, search-provider or model-provider errors to the client/model. Log details server-side.

Application-owned browser actions live in
`packages/ui/src/lib/assistant/actions/`. Add the action file and its explicit dispatcher
registration rather than putting input parsing or execution in `runner.ts`. The dispatcher
reserves exact call IDs before asynchronous work; the action must check its live fence
after awaits and before submitting output. Saved history is never an action queue.
`applyDocumentOperations` remains owned by the supported BlockNote bridge under
`assistant/editor/`; do not add a competing executor.
