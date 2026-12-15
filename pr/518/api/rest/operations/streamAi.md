# Stream stateless AI or continue/cancel an assistant task

`POST /ai`

Preserves existing BlockNote and browser-memory assistant requests. Workspace is resolved from body, note and optional X-Workspace-Id; conflicting contexts are rejected. Existing stateless access and credit rules remain unchanged. Durable tasks require sessionId and runId together for both continue and cancel, plus workspace item write and the original initiating user. Server binding must match workspace/session/run/task/user; no takeover. Continue additionally requires the one-shot token and validated pending results, does not rebill, and does not extend the deadline or step budget. No stream reconnection or tool replay from saved history is supported.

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

Type: `object`. One of:

- Option 1 (`object`, schema `ai_StatelessAiChat`): Existing POST /ai compatibility contract, including BlockNote editor context. Maximum request size 512000 UTF-8 JSON bytes. Messages are validated AI SDK v6 UIMessages, limited to 100 messages and 200 parts each, without remote file parts. Last message must be a user message containing nonblank text. This route does not accept session history replacement or create durable conversations.
  - `assistantMode` (`boolean`): Example: `false`.
  - `workspaceId` (`string<uuid>`): Example: `00000000-0000-4000-8000-000000000110`.
  - `noteId` (`string<uuid>`): Example: `00000000-0000-4000-8000-000000000113`.
  - `messages` (`array<object>`, required): Constraints: minItems: 1, maxItems: 100.
    - `id` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `prompt-123`.
    - `role` (`string`, required): Possible values: `user`, `assistant`. Example: `user`.
    - `parts` (`array`, required): Constraints: minItems: 1, maxItems: 200.
    - `additionalProperties` (`string`, additional properties)
  - `toolDefinitions` (`object`, schema `ai_AiToolDefinitions`)
    - `applyDocumentOperations` (`object`)
      - `description` (`string`): Constraints: maxLength: 10000. Example: `Apply validated operations to the current editor review`.
      - `inputSchema` (`object`, required)
        - …
      - `outputSchema` (`object`, required)
        - …
  - `additionalProperties` (`string`, additional properties)
- Option 2 (`object`, schema `ai_AiContinuation`): Existing one-shot assistant continuation. Maximum request size 512000 UTF-8 JSON bytes. Results must have unique toolCallId values and match pending calls. Tokens are write-only, short-lived, and never included in saved history.
  - `workspaceId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000110`.
  - `taskId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000115`.
  - `sessionId` (`string<uuid>`): Required together with runId for durable runs; forbidden for stateless tasks. Example: `00000000-0000-4000-8000-000000000111`.
  - `runId` (`string<uuid>`): Must match the server-side workspace/session/task/initiating-user binding. Example: `00000000-0000-4000-8000-000000000112`.
  - `action` (`string`, required): Possible values: `continue`. Example: `continue`.
  - `token` (`string`, required): Constraints: minLength: 32, maxLength: 200. Example: `example-one-shot-token-not-a-real-credential`.
  - `results` (`array<object>`, required): Constraints: minItems: 1, maxItems: 20.
    - `toolCallId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `call-123`.
    - `toolName` (`string`, required): Possible values: `openNoteForEditing`, `applyDocumentOperations`. Example: `openNoteForEditing`.
    - `output` (`string`, required): Untrusted JSON result, validated against the pending tool before use
  - `noteId` (`string<uuid>`): Example: `00000000-0000-4000-8000-000000000113`.
  - `documentState` (`object`): Transient editor context; not retained as durable history
    - `additionalProperties` (`string`, additional properties)
  - `toolDefinitions` (`object`, see schema `ai_AiToolDefinitions`)
- Option 3 (`object`, schema `ai_AiCancellation`): Only the initiating user may cancel. Durable runs require sessionId and runId together, matching the server-side workspace/session/task/user binding. Stateless tasks omit both. Delete permission alone does not authorize cancellation.
  - `workspaceId` (`string<uuid>`, schema `ai_workspaceId`, required): Example: `00000000-0000-4000-8000-000000000110`.
  - `taskId` (`string<uuid>`, schema `ai_taskId`, required): Example: `00000000-0000-4000-8000-000000000115`.
  - `sessionId` (`string<uuid>`, schema `ai_sessionId`): Required together with runId for durable runs; forbidden for stateless tasks. Example: `00000000-0000-4000-8000-000000000111`.
  - `runId` (`string<uuid>`, schema `ai_runId`): Must match the server-side workspace/session/task/initiating-user binding. Example: `00000000-0000-4000-8000-000000000112`.
  - `action` (`string`, required): Possible values: `cancel`. Example: `cancel`.

Example:

```json
{
  "assistantMode": false,
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "noteId": "00000000-0000-4000-8000-000000000113",
  "messages": [
    {
      "id": "prompt-123",
      "role": "user",
      "parts": [],
      "additionalProperties": "string"
    }
  ],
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
  },
  "additionalProperties": "string"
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

### 204

Initiating user's task cancelled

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
curl http://api.notopia.localhost/ai \
  --request POST \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'X-Workspace-Id: 00000000-0000-4000-8000-000000000110' \
  --header 'Content-Type: application/json' \
  --data '{
  "assistantMode": false,
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "noteId": "00000000-0000-4000-8000-000000000113",
  "messages": [
    {
      "id": "prompt-123",
      "role": "user",
      "parts": [],
      "additionalProperties": "string"
    }
  ],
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
  },
  "additionalProperties": "string"
}'
```
