# Admit an assistant run or continue it with native approval decisions

`POST /ai/workspaces/{workspaceId}/sessions/{sessionId}/runs`

Handler and in-repository callers are migrated. Replaces POST session messages for new prompts. Requires workspace item write and AI allowance. Validate the session and any note context before work or credit consumption. Persist one new user prompt, admit at most one active run per session, and load authoritative history from the server. Duplicate prompt IDs or an active run return 409 without a new debit. One accepted generation costs one credit across all continuations; deadline and cumulative step budget stay fixed. The stream supplies the admitted run binding and transient task metadata. Pending browser work supplies a one-shot proof for the complete pending batch, only to the initiating browser. Never persist those credentials or live document snapshots in history. Disconnect still aborts generation; no durable reconnect is introduced. Entire request is limited to 512000 UTF-8 JSON bytes. Alternatively accept a closed approval-decision envelope for an existing run, without admitting a new run or charging another credit. Missing or stale pending approvals fail closed with 409 approvalNotPending. Only the initiating user with current write access may decide one exact pending backend tool approval before its original deadline. Identical consumed decisions return 409 approvalAlreadyApplied; conflicting decisions return 409 approvalDecisionConflict. Neither starts a second continuation. Stored server history and tool input remain authoritative. The legacy POST session messages alias remains new-prompt-only.

## Servers

- `http://api.notopia.localhost`

## Authorization

Use one of the following options:

- Option 1:
  - `ai_Oauth2`: OAuth 2.0. Required scopes: `openid`. OAuth2 Security Scheme
    - Flow `authorizationCode`: authorization URL http://authentik.notopia.localhost/application/o/authorize/, token URL http://authentik.notopia.localhost/application/o/token/
    - Flow `password`: token URL http://authentik.notopia.localhost/application/o/token/
- Option 2:
  - `ai_OIDC`: OpenID Connect (http://authentik.notopia.localhost/application/o/api-web/.well-known/openid-configuration). Required scopes: `openid`. OpenID Connect Security Scheme

## Parameters

### Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `workspaceId` | `string<uuid>` | Yes | Workspace containing the shared conversation. Example: `00000000-0000-4000-8000-000000000110`. |
| `sessionId` | `string<uuid>` | Yes | Conversation belonging to the path workspace. Example: `00000000-0000-4000-8000-000000000111`. |

### Header parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `X-Workspace-Id` | `string<uuid>` | No | Optional workspace hint; must agree with the path or resolved note/request context. Example: `00000000-0000-4000-8000-000000000110`. |

## Request body

Required.

Content type: `application/json`

Exactly one purpose: admit a new user prompt, or submit native approval decisions to an existing run. Mixed bodies and unknown fields are rejected. Each variant is closed and the entire request is limited to 512000 UTF-8 JSON bytes.

Type: `object` (schema `ai_AiRunRequest`). One of:

- Option 1 (`object`, schema `ai_SendAiSessionMessage`): At most 512000 UTF-8 JSON bytes for the entire request. Only one new user message is accepted; messages/history, author IDs, workspace IDs and role overrides are rejected. The server loads authoritative history. A message ID is unique per session; duplicate IDs return 409, never debit or generate again. File parts, model/tool output and arbitrary custom parts are rejected.
  - `message` (`object`, required)
    - `id` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `prompt-123`.
    - `role` (`string`, required): Possible values: `user`. Example: `user`.
    - `parts` (`array<object>`, required): Must contain at least one nonblank text part. Constraints: minItems: 1, maxItems: 200. One of:
      - Option 1 (`object`)
        - …
      - Option 2 (`object`)
        - …
  - `noteId` (`string<uuid>`): Optional editor target, reauthorized by server; never establishes workspace access. Example: `00000000-0000-4000-8000-000000000113`.
  - `toolDefinitions` (`object`, schema `ai_AiToolDefinitions`)
    - `applyDocumentOperations` (`object`)
      - `description` (`string`): Constraints: maxLength: 10000. Example: `Apply validated operations to the current editor review`.
      - `inputSchema` (`object`, required)
        - …
      - `outputSchema` (`object`, required)
        - …
- Option 2 (`object`, schema `ai_SubmitAiApprovalResponse`): One native SDK decision for one server-recorded pending backend tool call. At most 512000 UTF-8 JSON bytes. No replacement history, tool input or identity. Gateway identity and the session path bind the initiator. No new admission or debit. The server validates live access and exact pending state before consuming a decision. Missing or stale pending state returns 409 approvalNotPending. No sensitive product tool is enabled by this contract; SDK issuance/resumption is verified with test tools.
  - `runId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000114`.
  - `taskId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000115`.
  - `approvalId` (`string`, required): Exact native SDK approval ID; the server supplies the corresponding tool call and input. Constraints: minLength: 1, maxLength: 200, pattern: \S. Example: `approval-123`.
  - `approved` (`boolean`, required): Example: `true`.

Example:

```json
{
  "message": {
    "id": "prompt-123",
    "role": "user",
    "parts": [
      {
        "type": "text",
        "text": "Summarize these notes"
      }
    ]
  },
  "noteId": "00000000-0000-4000-8000-000000000113",
  "toolDefinitions": {
    "applyDocumentOperations": {
      "description": "Apply validated operations to the current editor review",
      "inputSchema": {
        "type": "object",
        "additionalProperties": "string"
      },
      "outputSchema": {
        "additionalProperties": "string"
      }
    }
  }
}
```

## Responses

### 200

AI SDK v6 UIMessage SSE stream, not a JSON message list. Use specialized AI SDK transport, not the generated JSON SDK, for consumption. Events are data JSON chunks ending with data [DONE]. Task/continuation data are transient and private to the initiating browser; never expose credentials through history. A disconnect aborts generation, not a resumable stream. Errors after headers use stream error parts; persisted partial output records the terminal outcome.

Headers:

| Name | Type | Description |
| --- | --- | --- |
| `x-vercel-ai-ui-message-stream` | `string` | AI SDK UIMessage protocol version. Possible values: `v1`. Example: `v1`. |
| `Cache-Control` | `string` | Do not cache or transform the stream. Example: `no-cache`. |

Content type: `text/event-stream`

Type: `string`. Example: `data: {"type":"start","messageId":"reply-123"}

data: {"type":"finish"}

data: [DONE]

`.

Example:

```text
data: {"type":"start","messageId":"reply-123"}

data: {"type":"finish"}

data: [DONE]
```

### 400

Bad Request Error response

Content type: `application/json`

Type: `object` (schema `ai_Error`).

- `code` (`string`, required): Error code. Example: `EXAMPLE_CODE`.
- `message` (`string`, required): Human-readable error message. Example: `Example error`.
- `more_info` (`string`): URL with more information about the error. Example: `https://api.notopia.com/docs/errors/EXAMPLE_CODE`.

Example:

```json
{
  "code": "BAD_REQUEST",
  "message": "The request could not be understood by the server due to malformed syntax",
  "more_info": "https://api.notopia.com/docs/errors/BAD_REQUEST"
}
```

### 401

Unauthorized Error response

Content type: `application/json`

Type: `object`.

Example:

```json
{}
```

### 402

Feature or limit not included in the workspace plan

Content type: `application/json`

Error for a request blocked by the workspace plan. `code` is one of:
- `featureNotInPlan` (details.kind=feature): the feature is not included in the plan
- `planLimitExceeded` (details.kind=limit): the plan's usage limit has been reached

Type: `object` (schema `ai_PaymentRequiredError`).

- `code` (`string`, required): Error code. Example: `EXAMPLE_CODE`.
- `message` (`string`, required): Human-readable error message. Example: `Example error`.
- `more_info` (`string`): URL with more information about the error. Example: `https://api.notopia.com/docs/errors/EXAMPLE_CODE`.
- `details` (`object`)
  - `kind` (`string`, required): Possible values: `feature`, `limit`. Example: `limit`.
  - `key` (`string`, required): Example: `members`.
  - `current` (`integer<int64>`): Example: `5`.
  - `max` (`integer<int64>`): Example: `5`.
  - `requiredPlan` (`string`, required): Possible values: `plus`, `pro`. Example: `plus`.

Example:

```json
{
  "code": "planLimitExceeded",
  "message": "Feature or limit not included in the workspace plan",
  "more_info": "https://api.notopia.com/docs/errors/planLimitExceeded",
  "details": {
    "kind": "limit",
    "key": "members",
    "current": 5,
    "max": 5,
    "requiredPlan": "plus"
  }
}
```

### 403

Forbidden Error response

Content type: `application/json`

Type: `object` (see schema `ai_Error` above).

Example:

```json
{
  "code": "FORBIDDEN",
  "message": "You do not have permission to access this resource",
  "more_info": "https://api.notopia.com/docs/errors/FORBIDDEN"
}
```

### 404

Not Found Error response

Content type: `application/json`

Type: `object` (see schema `ai_Error` above).

Example:

```json
{
  "code": "NOT_FOUND",
  "message": "The requested resource was not found",
  "more_info": "https://api.notopia.com/docs/errors/NOT_FOUND"
}
```

### 409

Conflict: activeRunConflict, duplicateMessageId, staleSessionVersion, or invalidTaskState. No generation or additional charge is admitted. An active run blocks both new sends and deletion. Continuation replay/expiry is rejected.

Content type: `application/json`

Type: `object`.

- `code` (`string`, required): Possible values: `activeRunConflict`, `duplicateMessageId`, `staleSessionVersion`, `invalidTaskState`. Example: `activeRunConflict`.
- `message` (`string`, required): Example: `A generation is already active in this conversation.`.
- `activeRun` (`object`, schema `ai_AiRun`): Safe run summary, never a continuation credential. Running, awaiting-client and awaiting-approval are active. An interrupted run cannot resume; send a new prompt with a new message ID. Historical tool calls must never be replayed, including unresolved editing calls.
  - `id` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000112`.
  - `initiatedBy` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `user-123`.
  - `promptMessageId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `prompt-123`.
  - `status` (`string`, required): Possible values: `running`, `awaiting-client`, `awaiting-approval`, `completed`, `cancelled`, `failed`, `interrupted`. Example: `interrupted`.
  - `targetNoteId` (`string<uuid>`): Example: `00000000-0000-4000-8000-000000000113`.
  - `startedAt` (`string<date-time>`, required): Example: `2026-12-04T09:00:00Z`.
  - `finishedAt` (`string<date-time>`): Example: `2026-12-04T09:01:00Z`.
  - `errorCode` (`string`): Safe public code, never provider errors, credentials or tool payloads. Constraints: maxLength: 100. Example: `runInterrupted`.

Example:

```json
{
  "code": "activeRunConflict",
  "message": "A generation is already active in this conversation.",
  "activeRun": {
    "id": "00000000-0000-4000-8000-000000000112",
    "initiatedBy": "user-123",
    "promptMessageId": "prompt-123",
    "status": "interrupted",
    "targetNoteId": "00000000-0000-4000-8000-000000000113",
    "startedAt": "2026-12-04T09:00:00Z",
    "finishedAt": "2026-12-04T09:01:00Z",
    "errorCode": "runInterrupted"
  }
}
```

### 413

Request exceeds 512000 UTF-8 JSON bytes

Content type: `application/json`

Type: `object` (see schema `ai_Error` above).

Example:

```json
{
  "code": "requestTooLarge",
  "message": "AI requests must be at most 500 KB."
}
```

### 429

Per-user request or concurrent generation limit exceeded

Headers:

| Name | Type | Description |
| --- | --- | --- |
| `Retry-After` | `integer` | Seconds before retrying. Example: `60`. |

Content type: `application/json`

Type: `object` (see schema `ai_Error` above).

Example:

```json
{
  "code": "EXAMPLE_CODE",
  "message": "Example error",
  "more_info": "https://api.notopia.com/docs/errors/EXAMPLE_CODE"
}
```

### 500

Internal Server Error response

Content type: `application/json`

Type: `object` (see schema `ai_Error` above).

Example:

```json
{
  "code": "INTERNAL_SERVER_ERROR",
  "message": "An internal server error occurred. Please try again later",
  "more_info": "https://api.notopia.com/docs/errors/INTERNAL_SERVER_ERROR"
}
```

### 503

Required authorization, persistence, quota or model dependency unavailable; fail closed

Content type: `application/json`

Type: `object` (see schema `ai_Error` above).

Example:

```json
{
  "code": "EXAMPLE_CODE",
  "message": "Example error",
  "more_info": "https://api.notopia.com/docs/errors/EXAMPLE_CODE"
}
```

## Code samples

**cURL**

```bash
curl http://api.notopia.localhost/ai/workspaces/00000000-0000-4000-8000-000000000110/sessions/00000000-0000-4000-8000-000000000111/runs \
  --request POST \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'X-Workspace-Id: 00000000-0000-4000-8000-000000000110' \
  --header 'Content-Type: application/json' \
  --data '{
  "message": {
    "id": "prompt-123",
    "role": "user",
    "parts": [
      {
        "type": "text",
        "text": "Summarize these notes"
      }
    ]
  },
  "noteId": "00000000-0000-4000-8000-000000000113",
  "toolDefinitions": {
    "applyDocumentOperations": {
      "description": "Apply validated operations to the current editor review",
      "inputSchema": {
        "type": "object",
        "additionalProperties": "string"
      },
      "outputSchema": {
        "additionalProperties": "string"
      }
    }
  }
}'
```
