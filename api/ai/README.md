# AI session contract

The durable routes are contract-first and are not yet implemented. Existing
`POST /ai` behavior is unchanged by generation.

## Permission cases

Use existing `GetUserWorkspaceItemPermissions` capabilities, not role names.
Recheck access on every request and tool execution; derive identity from the
gateway, never from message metadata.

| Operation                       | Required capability | Additional condition                                                  |
| ------------------------------- | ------------------- | --------------------------------------------------------------------- |
| List/read sessions and messages | read                | Workspace-scoped lookup                                               |
| Create/rename/send              | write               | Send also requires AI allowance                                       |
| Continue/cancel durable task    | write               | Original initiating user; matching workspace/session/run/task binding |
| Continue durable task           | write               | Valid one-shot token and unique, validated pending tool results       |
| Delete                          | delete              | No live run; delete does not grant cancel/takeover                    |

Backend verification cases for Tasks 3–4:

- Reader sees shared history and attribution, but cannot create/rename/send.
- Writer can send but cannot delete without delete capability.
- Delete-only user can delete an idle session but cannot cancel an active run.
- A second writer cannot send during an active run or continue/cancel its owner's task.
- Missing membership and authorization outages fail closed; cross-workspace IDs
  cannot read or mutate history.
- Duplicate message IDs, stale rename versions, active-run sends/deletes, expired
  and replayed continuations fail without a new model call or credit debit.
- Client-supplied history, authorship, assistant/tool output, arbitrary custom
  parts and remote files are rejected by the durable send contract.
- At least one nonblank text part is required. Attached note IDs and editor
  targets are independently authorized; note names are untrusted display labels.
- Disconnect, failure and lease expiry leave safe partial/interrupted history,
  never an executable restored editor task.

## Transport and generation boundaries

`nx gen api` generates the joined client and AI NestJS server package.
`nx lint api` validates all surfaces. Scalar already renders the joined spec, so
the AI surface appears there without adding a duplicate source; its watch target
is registered in `apps/api-web/project.json`.

The generated NestJS CRUD controller can use `AiSessionApi`. Streaming has a
separate `AiSessionStreamApi` contract because the stock generator returns
`string | Promise<string> | Observable<string>` and does not implement AI SDK
stream piping, abort handling, status selection, authentication or validation.
Keep specialized stream controllers, as with existing `AiController`, rather
than mounting generated streaming controllers. Generated DTOs are types, not
runtime validators. CRUD implementations must also explicitly set 204 for delete
and validate cursor/limit query values.

Generated SDK methods recognize SSE, but they are not the AI SDK UIMessage
transport. Use specialized chat transport for sends/continuations/cancellation,
including cancellation's 204 response. React Query hooks are generated only for
CRUD/history, not these two SSE operations. The operation-classification hook in
`api/openapi-ts.config.ts` avoids the installed generator's SSE mutation-hook
symbol-resolution failure without removing stream types or SDK methods.

Continuation `sessionId`/`runId` must be supplied together. JSON Schema expresses
this with `dependentRequired`; application validation must enforce it too because
generated TypeScript interfaces do not express this constraint. Durable tasks
require both; stateless tasks omit both. Never persist tokens, live document
snapshots or unsanitized provider errors. Total request size is capped at 512000
UTF-8 JSON bytes, independently of individual field limits.
