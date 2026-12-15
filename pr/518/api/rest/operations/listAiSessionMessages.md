# Read saved messages and their run outcomes

`GET /ai/workspaces/{workspaceId}/sessions/{sessionId}/messages`

Requires workspace item read. Pages are selected by sequence DESC (newest first); each page's data is returned in sequence ASC for display. nextCursor retrieves messages older than the smallest sequence in the current page. New messages do not shift older pages. Rendering history never executes tools.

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

### Query parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `cursor` | `string` | No | Opaque cursor from the previous page, bound to workspace, resource and ordering. Invalid or mismatched cursors return 400. Omit for the first page. Constraints: minLength: 1, maxLength: 2000. Example: `eyJzZXF1ZW5jZSI6MjB9`. |
| `limit` | `integer` | No | Number of items per page. Default: `20`. Constraints: minimum: 1, maximum: 100. Example: `20`. |

## Responses

### 200

Saved messages, including attribution and safe run outcomes

Content type: `application/json`

Type: `object` (schema `ai_AiMessagePage`).

- `data` (`array<object>`, required): Constraints: maxItems: 100.
  - `id` (`string<uuid>`, required): Internal durable row ID, distinct from the opaque AI SDK messageId. Example: `00000000-0000-4000-8000-000000000114`.
  - `messageId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `prompt-123`.
  - `sessionId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000111`.
  - `runId` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000112`.
  - `run` (`object`, schema `ai_AiRun`, required): Safe run summary, never a continuation credential. Running, awaiting-client and awaiting-approval are active. An interrupted run cannot resume; send a new prompt with a new message ID. Historical tool calls must never be replayed, including unresolved editing calls.
    - `id` (`string<uuid>`, required): Example: `00000000-0000-4000-8000-000000000112`.
    - `initiatedBy` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `user-123`.
    - `promptMessageId` (`string`, required): Constraints: minLength: 1, maxLength: 200. Example: `prompt-123`.
    - `status` (`string`, required): Possible values: `running`, `awaiting-client`, `awaiting-approval`, `completed`, `cancelled`, `failed`, `interrupted`. Example: `interrupted`.
    - `targetNoteId` (`string<uuid>`): Example: `00000000-0000-4000-8000-000000000113`.
    - `startedAt` (`string<date-time>`, required): Example: `2026-12-04T09:00:00Z`.
    - `finishedAt` (`string<date-time>`): Example: `2026-12-04T09:01:00Z`.
    - `errorCode` (`string`): Safe public code, never provider errors, credentials or tool payloads. Constraints: maxLength: 100. Example: `runInterrupted`.
  - `sequence` (`integer`, required): Unique monotonic per-session ordering, not a timestamp. Constraints: minimum: 1, maximum: 9007199254740991. Example: `1`.
  - `role` (`string`, required): Possible values: `user`, `assistant`. Example: `user`.
  - `authorUserId` (`string`): Required for user messages, derived from gateway identity; absent for assistant. Constraints: minLength: 1, maxLength: 200. Example: `user-123`.
  - `parts` (`array<object>`, required): Sanitized, versioned UIMessage parts, including text, tools and attached-note data. Example: `[{"type":"text","text":"Summarize the project notes"}]`.
    - `additionalProperties` (`string`, additional properties)
  - `schemaVersion` (`integer`, required): Possible values: `1`. Example: `1`.
  - `createdAt` (`string<date-time>`, required): Example: `2026-12-04T09:00:00Z`.
- `nextCursor` (`string`): Absent when no more results. Constraints: minLength: 1, maxLength: 2000. Example: `eyJzZXF1ZW5jZSI6MjB9`.

Example:

```json
{
  "data": [
    {
      "id": "00000000-0000-4000-8000-000000000114",
      "messageId": "prompt-123",
      "sessionId": "00000000-0000-4000-8000-000000000111",
      "runId": "00000000-0000-4000-8000-000000000112",
      "run": {
        "id": "00000000-0000-4000-8000-000000000112",
        "initiatedBy": "user-123",
        "promptMessageId": "prompt-123",
        "status": "interrupted",
        "targetNoteId": "00000000-0000-4000-8000-000000000113",
        "startedAt": "2026-12-04T09:00:00Z",
        "finishedAt": "2026-12-04T09:01:00Z",
        "errorCode": "runInterrupted"
      },
      "sequence": 1,
      "role": "user",
      "authorUserId": "user-123",
      "parts": [
        {
          "additionalProperties": "string"
        }
      ],
      "schemaVersion": 1,
      "createdAt": "2026-12-04T09:00:00Z"
    }
  ],
  "nextCursor": "eyJzZXF1ZW5jZSI6MjB9"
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
curl 'http://api.notopia.localhost/ai/workspaces/00000000-0000-4000-8000-000000000110/sessions/00000000-0000-4000-8000-000000000111/messages?cursor=eyJzZXF1ZW5jZSI6MjB9&limit=20' \
  --header 'Authorization: Bearer ai_Oauth2'
```
