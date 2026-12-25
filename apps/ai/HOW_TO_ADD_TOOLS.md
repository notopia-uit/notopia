# AI tools

Each server tool lives in its own file under `src/ai/tools/`.
`tool-registry.ts` registers each tool once; `createCustomTools` and
`createAssistantTools` derive their tool sets from its scopes. They receive authenticated
`userId`, the resolved billing `workspaceId`, service adapters, and the request abort signal.
Never accept the acting user or billing workspace from model arguments.

Existing tools:

| Tool                          | Data source                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| `listWorkspaces`              | Authorization gRPC; general chat only                                                                   |
| `openNoteForEditing`          | Assistant-only browser handoff; live note/workspace/write authorization before exposing input           |
| `moveNote`                    | Assistant-only browser confirmation, then the existing single-note move API; live proposal scope checks |
| `searchNotes`                 | Workspace-filtered Meilisearch, followed by live note checks                                            |
| `getNote`                     | User-aware note metadata gRPC; not document content                                                     |
| `getNoteWorkspace`            | User-aware note gRPC; restricted to the active workspace                                                |
| `readIndexedNoteContent`      | Last committed search content, at most 20,000 characters, marked potentially stale                      |
| `batchGetNotes`               | Assistant-only metadata for up to 10 distinct notes, with explicit missing results                      |
| `batchReadIndexedNotes`       | Assistant-only committed text for up to 10 notes, sharing 30,000 characters equally                     |
| `readIndexedNoteContentRange` | Assistant-only committed text ranges, at most 20,000 UTF-16 code units per call, source-version checked |
| `findInIndexedNote`           | Assistant-only literal search, at most 20 matches within the first 1,000,000 UTF-16 code units          |
| `getWorkspaceContext`         | Assistant-only active workspace ID and current caller read/write/delete capabilities                    |
| `getWorkspaceTree`            | Assistant-only user-aware note gRPC; folder/note identities, depth 1–3, capped at 500 returned nodes    |

Use `tool()` from `ai`, bounded Zod schemas and the existing execution wrapper, which rechecks
read permission and sanitizes failures. Return `null` for missing/trashed records. Check the
note's live workspace before returning content; search data alone is not authoritative.
To add a server tool, create its factory with `defineServerTool(inputSchema, create)`.
The callback receives `ToolContext` and that same input schema; return the native
`tool({ inputSchema, ... })` definition. Register the factory once in `tool-registry.ts`:

```ts
myTool: { scope: 'assistant', create: createMyTool },
```

Use `shared` for editor and assistant tools, `editor` for editor-only tools, or
`assistant` for assistant-only tools. Tool names and scope-specific return types are
inferred from this registration. Shared execution and note checks
live in `tool-context.ts`; reuse them rather than duplicating authorization/error handling.
New data sources belong in top-level NestJS modules. Internal service calls use existing
gRPC contracts; adding a tool must not silently add dependencies on public REST endpoints.

Assistant-only registrations do not change editor generation. The registry derives
the saved-history allowlist and strict input validators from the factory's schema;
do not maintain another name list or duplicate input schemas in `session-transcript.ts`.
Editor-only tools stay excluded from assistant history. Browser registrations supply
their input schema directly; omitting it keeps records display-only, as for BlockNote
operations. Browser registration alone never enables execution or continuation handling.
Add a human-readable display label in the assistant view when needed.
Range and literal-search offsets use JavaScript UTF-16 code
units. `sourceVersion` identifies the indexed text, not a live document or committed revision;
pass it on later range reads to detect changed content. Missing index documents return null.

`getWorkspaceTree` accepts an optional root folder ID and depth 1–3 (default 2).
It uses the trusted user/workspace through note gRPC and the existing authorized
tree query, excluding trash and rejecting roots from another workspace. The response
includes IDs/names, folder icons, requested depth, node count/limit and `truncated`.
The 500-node cap counts the root, preserves ancestors and uses deterministic
folder-first depth-first ordering. It is applied after retrieval: database work,
gRPC payload size and peak memory remain potentially unbounded. A depth-limited
or truncated result is not a complete tree. Repeating the same request is not
pagination; a wide subtree may still have unreachable omitted items.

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

Browser tool schemas live in one `<tool-name>.schemas.ts` file per tool.
`<toolName>InputSchema` validates model arguments; `<toolName>OutputSchema`
validates the browser's output; `<toolName>ResultSchema` validates the continuation
envelope `{toolCallId, toolName, output}`. Request parsing and retained-task
validation reuse these schemas. `applyDocumentOperations` is the exception for
input: BlockNote supplies its input schema through validated `toolDefinitions`;
its local schema file defines only the output and continuation result.

`assistant-results.ts` dispatches browser results through an explicit tool-name
`switch` and private per-tool handlers. Keep owner/call identity and duplicate
checks shared; put tool-specific output/context checks in its handler. New tools
must have an explicit case; never let an unknown tool fall through as an editor
result. `moveNote` is enabled for writable assistant tasks without an editing
target. The initial segment offers move or open-editor, never streamed document
operations. Buffer both initial browser inputs until validating/persisting the
batch; reject mixed move/open/approval calls without actionable input or a ticket.
Once an editor is open, keep moves unavailable. A completed metadata approval
may lead to a move in the next segment; do not confuse that with a mixed batch.

The AI service merges server tools with the allowlisted BlockNote client editing tool.
Only `applyDocumentOperations` definitions are accepted and only for users with write
permission. These operations execute in the browser. Reuse BlockNote's exported integration
rather than copying its internal implementation. Additional editor tools, live document reads,
graphs and move actions require separate integration work when suitable contracts exist.

Tool choice remains automatic. `NOTOPIA_AI_MAX_STEPS` bounds the server-side loop; all steps
within one accepted generation consume one credit. A tool failure must not expose raw gRPC,
Redis, search-provider or model-provider errors to the client/model. Log details server-side.
