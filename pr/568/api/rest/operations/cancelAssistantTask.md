# Cancel the initiating user's assistant task

`POST /ai/assistant/cancel`

Invalidates the existing task. Saved-session tasks require sessionId and runId together, workspace write access and the original initiating user. Does not grant cancellation takeover or refund uncertain started generation.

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

Only the initiating user may cancel. Durable runs require sessionId and runId together, matching the server-side workspace/session/task/user binding. Stateless tasks omit both. Delete permission alone does not authorize cancellation.

Type: `object` (schema `ai_AiCancellation`).

- `workspaceId` (`string<uuid>`, schema `ai_workspaceId`, required): Example: `00000000-0000-4000-8000-000000000110`.
- `taskId` (`string<uuid>`, schema `ai_taskId`, required): Example: `00000000-0000-4000-8000-000000000115`.
- `sessionId` (`string<uuid>`, schema `ai_sessionId`): Required together with runId for durable runs; forbidden for stateless tasks. Example: `00000000-0000-4000-8000-000000000111`.
- `runId` (`string<uuid>`, schema `ai_runId`): Must match the server-side workspace/session/task/initiating-user binding. Example: `00000000-0000-4000-8000-000000000112`.
- `action` (`string`, required): Possible values: `cancel`. Example: `cancel`.

Example:

```json
{
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "taskId": "00000000-0000-4000-8000-000000000115",
  "sessionId": "00000000-0000-4000-8000-000000000111",
  "runId": "00000000-0000-4000-8000-000000000112",
  "action": "cancel"
}
```

## Responses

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
curl http://api.notopia.localhost/ai/assistant/cancel \
  --request POST \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'X-Workspace-Id: 00000000-0000-4000-8000-000000000110' \
  --header 'Content-Type: application/json' \
  --data '{
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "taskId": "00000000-0000-4000-8000-000000000115",
  "sessionId": "00000000-0000-4000-8000-000000000111",
  "runId": "00000000-0000-4000-8000-000000000112",
  "action": "cancel"
}'
```
