# Cancel the initiating user's assistant run

`POST /ai/workspaces/{workspaceId}/sessions/{sessionId}/runs/{runId}/cancel`

Handler and in-repository callers are migrated. Replaces action=cancel on POST /ai for session-bound tasks. Requires workspace item write plus the original initiating user, including repeated requests. Match the path workspace/session/run/task before cancellation; inaccessible/cross-workspace IDs return 404, another initiator is forbidden, and a task mismatch returns 409. Cancel live work and checkpoint its outcome. An already terminal authorized run with a still-valid matching task proof returns 204 without changing its outcome, starting work or debiting credit. An expired or unavailable task proof returns 409; a run ID alone cannot establish task ownership. Delete permission alone never permits cancellation or takeover. Cancellation does not undo browser suggestions or completed side effects, Accept/Discard review or separate Commit. No Workflow cutover is introduced. Maximum request size 512000 UTF-8 JSON bytes.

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

At most 512000 UTF-8 JSON bytes. The task must match the path workspace/session/run and original initiating user. No body ownership overrides or action discriminator. Repeated cancellation of the same authorized terminal run is a successful no-op; a mismatching task is rejected, never used to cancel another run.

Type: `object` (schema `ai_CancelAiRun`).

- `taskId` (`string<uuid>`, schema `ai_taskId`, required): Example: `00000000-0000-4000-8000-000000000115`.

Example:

```json
{
  "taskId": "00000000-0000-4000-8000-000000000115"
}
```

## Responses

### 204

Cancellation accepted, or matching authorized run already terminal; no response body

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
curl http://api.notopia.localhost/ai/workspaces/00000000-0000-4000-8000-000000000110/sessions/00000000-0000-4000-8000-000000000111/runs/00000000-0000-4000-8000-000000000112/cancel \
  --request POST \
  --header 'Authorization: Bearer ai_Oauth2' \
  --header 'X-Workspace-Id: 00000000-0000-4000-8000-000000000110' \
  --header 'Content-Type: application/json' \
  --data '{
  "taskId": "00000000-0000-4000-8000-000000000115"
}'
```
