# Assistant backend tool expansion

**Status:** User selected the five retrieval tools. Implemented and locally verified.

## Scope

Expand the workspace assistant's backend capabilities without bringing back
Workflow, changing dependencies, or bypassing browser editing and Commit.
Keep the current server-tool approval policy unchanged.

The request is to research a broad list, then add useful tools. The user selected
the five retrieval tools; contract expansion and writes remain future work.
Do not register this entire catalog merely to maximize tool count.

## Evidence

- `apps/ai/src/ai/tools/custom-tools.ts`: assistant retrieval currently includes
  `searchNotes`, `getNote`, `getNoteWorkspace`, `readIndexedNoteContent`.
  `listWorkspaces` exists but is excluded from assistant tasks.
- `apps/ai/src/note/note.service.ts` and `proto/note/note.proto`: authenticated
  note metadata and workspace lookup are available. Metadata also has `updated_at`
  and `icon` in the contract, but the AI adapter currently omits them.
- `apps/ai/src/search/search.service.ts`: indexed content is currently truncated
  to 20,000 characters. Search excerpts are bounded and may be stale.
- `apps/search-worker/seed/seed.ts`: filterable fields are workspace ID and tags;
  name is sortable. Folder/date filtering needs additional work.
- `api/note/paths/`: public contracts describe tree, graph, links, folder/note
  creation and renaming, moves, trash/restore, publication and membership.
  Their existence is not an authorized internal integration.
- `api/document/paths/`: public revision listing/retrieval and Commit exist;
  no document gRPC service is currently defined under `proto/`.
- `proto/billing/billing.proto`: workspace entitlements are available, but access
  checks must precede model-facing disclosure.

External reference: official Notion MCP documentation groups tools around search,
fetch, navigation/backlinks, and explicit page operations. This is inspiration,
not a proposal to add Notion or MCP as a dependency:

- https://developers.notion.com/guides/mcp/tools-search
- https://developers.notion.com/guides/mcp/tools-pages

General web search returned a payment error; research used official docs directly
and Context7. No claim of an exhaustive market comparison.

## Candidate catalog

### A. Existing data sources, no new service contract expected

These still require implementation, authorization checks and focused tests.

| Candidate                     | Purpose                                                          | Important limitation                                                       |
| ----------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `batchGetNotes`               | Read metadata for a small explicit set of note IDs               | Bounded concurrency; authorize each note                                   |
| `batchReadIndexedNotes`       | Gather committed content from several notes in one approved call | Shared total character budget, explicit per-note missing/truncated results |
| `readIndexedNoteContentRange` | Read a bounded later section of a long note                      | Indexed text only; detect changed source between reads                     |
| `findInIndexedNote`           | Return bounded literal-match excerpts with offsets               | No arbitrary regex; committed text, not live editor state                  |
| `getWorkspaceContext`         | Read active workspace identity and caller capabilities           | Server-resolved workspace only; avoid exposing member/payer data           |

Prefer improving existing tools over adding aliases:

- Extend `getNote` with available update time/icon where useful.
- Extend `searchNotes` with bounded tag filtering and pagination after checking
  the installed search API; never accept a raw provider filter expression.
- Return source metadata suitable for citations from retrieval tools.
- Add source-change metadata to indexed content before promising reliable
  range pagination. The current search document must be checked for a suitable
  revision marker; otherwise use a content version derived from fetched text.

### B. Navigation and discovery requiring new internal contracts

| Candidate             | Purpose                                 | Integration needed                                                  |
| --------------------- | --------------------------------------- | ------------------------------------------------------------------- |
| `listFolderChildren`  | Browse direct child folders and notes   | User-aware note gRPC                                                |
| `getWorkspaceTree`    | Browse bounded subtree depth            | User-aware note gRPC; node/response caps                            |
| `getFolderPath`       | Explain a note/folder's location        | User-aware ancestor lookup                                          |
| `listRecentNotes`     | Find recently changed notes             | Authoritative paginated query or new index fields/settings          |
| `listWorkspaceTags`   | Discover tags in use                    | Authorized aggregation contract; define exact versus indexed counts |
| `getNoteLinks`        | Read outgoing note references           | Note gRPC; target visibility checks                                 |
| `getNoteBacklinks`    | Find notes linking to a target          | Note gRPC; source visibility checks                                 |
| `getNoteNeighborhood` | Explore a bounded local graph           | Note gRPC; depth and plan limits                                    |
| `getWorkspaceGraph`   | Explore workspace relationships         | Note gRPC; feature gate and strict size limits                      |
| `getWorkspaceStats`   | Count notes/folders/tags and trash      | Authoritative aggregate query; define inclusion rules               |
| `listTrashedItems`    | Inspect recoverable workspace items     | User-aware paginated note gRPC                                      |
| `getWorkspaceMembers` | Resolve visible collaborators and roles | Authorized membership contract; minimize personal information       |

### C. Historical content requiring document-service integration

| Candidate                 | Purpose                                   | Integration needed                                              |
| ------------------------- | ----------------------------------------- | --------------------------------------------------------------- |
| `listNoteRevisions`       | Find retained committed versions          | Document gRPC; ownership and retention policy                   |
| `readNoteRevision`        | Retrieve one committed historical version | Document gRPC; bounded content                                  |
| `compareNoteRevisions`    | Return a bounded deterministic diff       | Authorized revision reads and explicit comparison limits        |
| `getCommittedNoteOutline` | Read structured headings/blocks           | Committed structured document contract; not live editor content |

Do not mislabel extracted plain-text headings as an authoritative block tree.

### D. Explicit write tools, later and separately approved

All require new or extended internal command contracts, execution-time write
authorization, bounded targets, conflict handling and mutation idempotency.
The existing one-shot approval ticket alone is not distributed exactly-once
delivery and must not be treated as mutation idempotency.

| Candidate               | Purpose                                  | Additional guard                                                |
| ----------------------- | ---------------------------------------- | --------------------------------------------------------------- |
| `createNote`            | Create an empty note in a chosen folder  | No generated-content write/Commit bypass                        |
| `renameNote`            | Change a note title                      | Expected-current-state conflict check                           |
| `createFolder`          | Add a folder                             | Valid authorized parent; naming rules                           |
| `renameFolder`          | Rename a folder                          | Expected-current-state conflict check                           |
| `moveWorkspaceItems`    | Move a bounded group of notes/folders    | Same workspace, no cycles, preview exact targets                |
| `trashWorkspaceItems`   | Move selected items to recoverable trash | Exact bounded targets; no permanent delete                      |
| `restoreWorkspaceItems` | Restore selected trashed items           | Parent restoration/conflict rules                               |
| `duplicateNote`         | Copy a committed note                    | New document-copy contract and defined attachment/link behavior |
| `publishNote`           | Make a note public                       | Explicit disclosure warning, feature/quota checks               |
| `unpublishNote`         | Remove public access                     | Verify actual resulting publication state                       |

### E. Optional informational tools

| Candidate                  | Purpose                                    | Caveat                                                                                                      |
| -------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `getWorkspaceEntitlements` | Explain enabled features and plan limits   | Authorized active workspace; do not expose payer details                                                    |
| `getAiUsage`               | Explain current allowance and reset window | Define an authoritative read-only usage snapshot first                                                      |
| `listAccessibleWorkspaces` | Help locate another workspace              | Existing tool is deliberately excluded today; separate scope decision, never silently switch task workspace |

Total: **34 candidate new tools**, plus improvements to existing retrieval tools.
This is a roadmap, not a recommendation to enable all 34 together.

## Deliberately not proposed for the first rollout

- Permanent deletion, empty-trash, role changes, invitations, billing changes.
- Arbitrary SQL, shell execution, arbitrary HTTP fetching, or arbitrary service
  method invocation.
- Direct live collaborative document edits or server-side Commit on behalf of
  the browser review flow.
- Tag mutation without a defined ownership model: note tags are currently
  read-only in the public note schema.
- Separate `summarizeNote`, `answerQuestion`, `compareNotes` and similar tools
  that merely ask another model to do work the assistant can do after retrieval.
- Separate near-identical search tools for every filter combination.

## Implementation waves

1. **Retrieval first:** implement the five A tools and improve existing metadata,
   search filters and citation data where verified. Keep adapters/tool factories
   straightforward; no new routing framework or tool registry abstraction.
2. **Navigation:** add folder children/tree/path, links/backlinks, recent notes.
   Start from `proto/`, implement authorized service queries, generate with Nx,
   then add AI adapters and individual tool factories.
3. **History and discovery:** add revision reads/diffs, graph and aggregates
   where feature gates and bounded contracts are available.
4. **Mutations:** implement a separately selected set after establishing command
   idempotency, concurrency semantics and approval descriptions. No automatic
   retry after an uncertain write result.

Register only the selected tools. Keep user identity and task workspace
server-owned. Keep the existing task credit, deadline, step budget, native
approval batching, sanitized failures and render-only saved history.
New tools must not become available in editor generation incidentally just
because the assistant and editor share `createCustomTools`.

## Selected implementation

- `createAssistantTools` adds the five approved tools without changing the editor
  factory. The existing assistant assembly applies approval to all nine server tools.
- Batches accept 1–10 unique IDs, execute sequentially and check cancellation between
  records. Content shares 30,000 characters equally, capped at 20,000 per note.
- Indexed snapshots retain complete text internally for bounded range retrieval.
  A SHA-256 text fingerprint is only a source-change marker, not an authorization
  credential or an authoritative document revision. Existing single-note reads
  retain their 20,000-character output cap.
- Ranges use UTF-16 offsets and optionally require the previous source version.
  Literal search is case-sensitive, non-regex and non-overlapping; it scans at
  most 1,000,000 UTF-16 code units and returns at most 20 excerpts.
- Workspace context reveals the current workspace ID and caller capabilities only.
- Saved transcript allowlists and frontend display labels include all five tools.
- No service contracts, dependencies, browser editing behavior or approval endpoints
  changed. Search/filter/metadata improvements from the broader catalog are deferred.

### Verification results

- AI tests: 166 passed; 36 infrastructure-dependent Redis/PostgreSQL cases skipped.
- UI tests: 57 passed.
- AI, UI and web typecheck/test targets passed.
- AI and UI lint with fixes passed; `git diff --check` passed.
- New tests cover bounded batches, missing records, workspace isolation,
  cancellation, source changes, UTF-16 ranges, literal matching, scan bounds,
  sanitized provider failures, unchanged editor factories, and native
  approve/deny plus safe saved history for each new tool.
- Logs: `tmp/ai/retrieval-final-checks.log` and
  `tmp/ai/retrieval-final-lint.log`.
- These are local mocked-provider/service checks, not a live-stack integration
  or a new rendered-browser verification run.

## Verification for each selected wave

- Schema bounds, malformed arguments and safe error messages.
- Current workspace/user checks, cross-workspace rejection, revocation and trash.
- One approval per exposed server invocation; denial causes zero tool effects.
- Batch partial/missing results with no unauthorized record leakage.
- Range boundaries, Unicode offset semantics, source changes and output budgets.
- Contract generation and service tests for any new internal RPC.
- Mutation conflict/idempotency tests before any write tool is exposed.
- AI lint/typecheck/tests, affected service checks, UI typecheck and approval
  browser regression when tool output/approval rendering changes.
- Clearly report infrastructure-dependent skips rather than claiming live-stack
  coverage.
