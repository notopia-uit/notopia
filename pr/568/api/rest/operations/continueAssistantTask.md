# Continue an assistant task with browser-tool results

`POST /ai/assistant/continue`

Requires the original initiating user, workspace access, one-shot token and exactly the pending browser-tool results. Saved-session tasks require sessionId and runId together and workspace write access. No replacement history or takeover is accepted. Continues without another monthly credit and retains the original deadline and cumulative step budget.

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

### Header parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `X-Workspace-Id` | `string<uuid>` | No | Optional workspace hint; must agree with resolved request context. Example: `00000000-0000-4000-8000-000000000110`. |

## Request body

Required.

Content type: `application/json`

Existing one-shot assistant continuation. Maximum request size 512000 UTF-8 JSON bytes. Results must have unique toolCallId values and match pending calls. Tokens are write-only, short-lived, and never included in saved history.

Type: `object` (schema `ai_AiContinuation`).

- `workspaceId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000110`.
- `taskId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000115`.
- `sessionId` (`string<uuid>`): Required together with runId for durable runs; forbidden for stateless tasks. Example: `00000000-0000-4000-8000-000000000111`.
- `runId` (`string<uuid>`): Must match the server-side workspace/session/task/initiating-user binding. Example: `00000000-0000-4000-8000-000000000112`.
- `action` (`string`, required): Possible values: `continue`. Example: `continue`.
- `token` (`string`, required): Constraints: minLength: 32, maxLength: 200. Example: `example-one-shot-token-not-a-real-credential`.
- `results` (`array<object>`, required): A move result must be the only result and must not include editor noteId, documentState or toolDefinitions on the request. Constraints: minItems: 1, maxItems: 20. One of:
  - Option 1 (`object`)
    - `[0]` (`object`)
      - `toolCallId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `open-call-123`.
      - `toolName` (`string`, required): Possible values: `openNoteForEditing`. Example: `openNoteForEditing`.
      - `output` (`object`, required)
        - …
    - `[1]` (`object`)
      - `toolCallId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `edit-call-123`.
      - `toolName` (`string`, required): Possible values: `applyDocumentOperations`. Example: `applyDocumentOperations`.
      - `output` (`object`, required)
        - …
  - Option 2 (`object`): Browser-reported result for one retained moveNote proposal. This does not prove to the AI backend that a mutation occurred. Move continuation handling is staged separately; the tool is not enabled for existing clients yet.
    - `toolCallId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `move-call-123`.
    - `toolName` (`string`, required): Possible values: `moveNote`. Example: `moveNote`.
    - `output` (`object`, required)
      - `status` (`string`, required): Moved only after mutation success; declined only before a mutation request. Possible values: `moved`, `declined`. Example: `declined`.
- `noteId` (`string<uuid>`): Example: `00000000-0000-4000-8000-000000000113`.
- `documentState` (`object`): Transient editor context; not retained as durable history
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
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "taskId": "00000000-0000-4000-8000-000000000115",
  "sessionId": "00000000-0000-4000-8000-000000000111",
  "runId": "00000000-0000-4000-8000-000000000112",
  "action": "continue",
  "token": "example-one-shot-token-not-a-real-credential",
  "results": [
    {
      "": {
        "toolCallId": "edit-call-123",
        "toolName": "applyDocumentOperations",
        "output": {
          "status": "ok"
        }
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
- `activeRun` (`object`, schema `ai_AiRun`): Safe run summary, never a continuation credential. Only running and awaiting-client are active. An interrupted run cannot resume; send a new prompt with a new message ID. Historical tool calls must never be replayed, including unresolved editing calls.
  - `id` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000112`.
  - `initiatedBy` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `user-123`.
  - `promptMessageId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `prompt-123`.
  - `status` (`string`, required): Possible values: `running`, `awaiting-client`, `completed`, `cancelled`, `failed`, `interrupted`. Example: `interrupted`.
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
curl http://api.notopia.localhost/ai/assistant/continue \
  --request POST \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'X-Workspace-Id: 00000000-0000-4000-8000-000000000110' \
  --header 'Content-Type: application/json' \
  --data '{
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "taskId": "00000000-0000-4000-8000-000000000115",
  "sessionId": "00000000-0000-4000-8000-000000000111",
  "runId": "00000000-0000-4000-8000-000000000112",
  "action": "continue",
  "token": "example-one-shot-token-not-a-real-credential",
  "results": [
    {
      "": {
        "toolCallId": "edit-call-123",
        "toolName": "applyDocumentOperations",
        "output": {
          "status": "ok"
        }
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
