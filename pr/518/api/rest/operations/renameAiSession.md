# Rename a shared conversation

`PATCH /ai/workspaces/{workspaceId}/sessions/{sessionId}`

Requires workspace item write. Maximum request size 512000 bytes. Trim title and reject blank values. Version must match the current session or return 409; a successful mutation increments it.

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

## Request body

Required.

Content type: `application/json`

Type: `object` (schema `ai_RenameAiSession`).

- `title` (`string`, schema `ai_title`, required): Trimmed nonblank title; deterministic first-prompt default, no model charge. Constraints: minLength: 1, maxLength: 200, pattern: \S. Example: `Summarize the project notes`.
- `version` (`integer`, schema `ai_version`, required): Optimistic mutation version. Constraints: minimum: 1, maximum: 2147483647. Example: `1`.

Example:

```json
{
  "title": "Summarize the project notes",
  "version": 1
}
```

## Responses

### 200

Renamed session with updated version

Content type: `application/json`

Type: `object` (schema `ai_AiSession`).

- `id` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000111`.
- `workspaceId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000110`.
- `title` (`string`, required): Trimmed nonblank title; deterministic first-prompt default, no model charge. Constraints: minLength: 1, maxLength: 200, pattern: \S. Example: `Summarize the project notes`.
- `createdBy` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `user-123`.
- `createdAt` (`string<date-time>`, required): Example: `2026-12-04T09:00:00Z`.
- `updatedAt` (`string<date-time>`, required): Example: `2026-12-04T09:01:00Z`.
- `lastActivityAt` (`string<date-time>`, required): Example: `2026-12-04T09:01:00Z`.
- `version` (`integer`, required): Optimistic mutation version. Constraints: minimum: 1, maximum: 2147483647. Example: `1`.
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
  "id": "00000000-0000-4000-8000-000000000111",
  "workspaceId": "00000000-0000-4000-8000-000000000110",
  "title": "Summarize the project notes",
  "createdBy": "user-123",
  "createdAt": "2026-12-04T09:00:00Z",
  "updatedAt": "2026-12-04T09:01:00Z",
  "lastActivityAt": "2026-12-04T09:01:00Z",
  "version": 1,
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
- `activeRun` (`object`, see schema `ai_AiRun`): Safe run summary, never a continuation credential. Running, awaiting-client and awaiting-approval are active. An interrupted run cannot resume; send a new prompt with a new message ID. Historical tool calls must never be replayed, including unresolved editing calls.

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
curl http://api.notopia.localhost/ai/workspaces/00000000-0000-4000-8000-000000000110/sessions/00000000-0000-4000-8000-000000000111 \
  --request PATCH \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'Content-Type: application/json' \
  --data '{
  "title": "Summarize the project notes",
  "version": 1
}'
```
