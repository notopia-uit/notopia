# Submit the pending browser-action batch and resume streaming

`POST /ai/workspaces/{workspaceId}/sessions/{sessionId}/runs/{runId}/client-results`

Handler and in-repository callers are migrated. Replaces action=continue on POST /ai for session-bound tasks. Requires workspace item write and the original initiating user. Validate the path workspace/session/run, task and one-shot token against the current pending state; inaccessible/cross-workspace IDs return 404, another initiator is forbidden, and stale/replayed claims return 409. Validate all exact pending outputs and reauthorize the editing target before resuming. No arbitrary messages, partial-result accumulation or history replacement. Acquire continuation throttle/concurrency controls but never a second credit debit; do not extend deadline or step budget. Subsequent pending work issues a fresh one-shot proof through the initiating stream. This is execution-result submission, not human approval or document Commit. Disconnect aborts resumed generation. Maximum request size 512000 UTF-8 JSON bytes.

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
| `runId` | `string<uuid>` | Yes | Run belonging to the path workspace and session. Example: `00000000-0000-4000-8000-000000000112`. |

### Header parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `X-Workspace-Id` | `string<uuid>` | No | Optional workspace hint; must agree with the path or resolved note/request context. Example: `00000000-0000-4000-8000-000000000110`. |

## Request body

Required.

Content type: `application/json`

Submit the complete pending batch, at most 512000 UTF-8 JSON bytes. The one-shot token identifies the current server-recorded continuation; every pending call must appear exactly once, with no extra or duplicate toolCallId. Partial submissions are rejected, not accumulated. Path workspace/session/run, initiating user, task, current pending state and one-shot token must all match. Replayed/stale claims return 409 without another model call or debit. No messages/history, acting identity, action discriminator or body workspace/session/run overrides are accepted. The existing task/token proof is temporary until the Stage 05 runtime cutover.

Type: `object` (schema `ai_SubmitAiClientActionResult`).

- `taskId` (`string<uuid>`, schema `ai_taskId`, required): Example: `00000000-0000-4000-8000-000000000115`.
- `token` (`string`, schema `ai_token`, required): Constraints: minLength: 32, maxLength: 200. Example: `example-one-shot-token-not-a-real-credential`.
- `results` (`array<object>`, required): Exact complete pending batch; toolCallId uniqueness is checked at runtime. Constraints: minItems: 1, maxItems: 20. One of:
  - Option 1 (`object`)
    - `toolCallId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `call-open-123`.
    - `toolName` (`string`, required): Possible values: `openNoteForEditing`. Example: `openNoteForEditing`.
    - `output` (`object`, schema `ai_AiOpenNoteOutput`, required)
      - `noteId` (`string<uuid>`, required): Must equal the server-recorded editing target. Example: `00000000-0000-4000-8000-000000000113`.
      - `ready` (`boolean`, required): Must be true; false is not a successful open result. Example: `true`.
  - Option 2 (`object`)
    - `toolCallId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `call-edit-123`.
    - `toolName` (`string`, required): Possible values: `applyDocumentOperations`. Example: `applyDocumentOperations`.
    - `output` (`object`, schema `ai_AiDocumentOperationsOutput`, required)
      - `status` (`string`, required): Possible values: `ok`. Example: `ok`.
- `noteId` (`string<uuid>`): Must match the recorded target, including absence when no target is recorded. Example: `00000000-0000-4000-8000-000000000113`.
- `documentState` (`object`, schema `ai_documentState`): Transient editor context; not retained as durable history
  - `additionalProperties` (`string`, additional properties)
- `toolDefinitions` (`object`, schema `ai_AiToolDefinitions`)
  - `applyDocumentOperations` (`object`)
    - `description` (`string`): Constraints: maxLength: 10000. Example: `Apply validated operations to the current editor review`.
    - `inputSchema` (`object`, required)
      - `type` (`string`, required): Possible values: `object`. Example: `object`.
      - `additionalProperties` (`string`, additional properties)
    - `outputSchema` (`object`, required)
      - `additionalProperties` (`string`, additional properties)

Example:

```json
{
  "taskId": "00000000-0000-4000-8000-000000000115",
  "token": "example-one-shot-token-not-a-real-credential",
  "results": [
    {
      "toolCallId": "call-open-123",
      "toolName": "openNoteForEditing",
      "output": {
        "noteId": "00000000-0000-4000-8000-000000000113",
        "ready": true
      }
    }
  ],
  "noteId": "00000000-0000-4000-8000-000000000113",
  "documentState": {
    "additionalProperties": "string"
  },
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
curl http://api.notopia.localhost/ai/workspaces/00000000-0000-4000-8000-000000000110/sessions/00000000-0000-4000-8000-000000000111/runs/00000000-0000-4000-8000-000000000112/client-results \
  --request POST \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'X-Workspace-Id: 00000000-0000-4000-8000-000000000110' \
  --header 'Content-Type: application/json' \
  --data '{
  "taskId": "00000000-0000-4000-8000-000000000115",
  "token": "example-one-shot-token-not-a-real-credential",
  "results": [
    {
      "toolCallId": "call-open-123",
      "toolName": "openNoteForEditing",
      "output": {
        "noteId": "00000000-0000-4000-8000-000000000113",
        "ready": true
      }
    }
  ],
  "noteId": "00000000-0000-4000-8000-000000000113",
  "documentState": {
    "additionalProperties": "string"
  },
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
