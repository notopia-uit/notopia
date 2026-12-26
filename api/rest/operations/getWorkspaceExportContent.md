# Read latest committed content for workspace export

`POST /document/workspaces/{workspaceId}/export-content`

## Servers

- `http://api.notopia.localhost`

## Authorization

Use one of the following options:

- Option 1:
  - `document_Oauth2`: OAuth 2.0. Required scopes: `openid`. OAuth2 Security Scheme
    - Flow `authorizationCode`: authorization URL http://authentik.notopia.localhost/application/o/authorize/, token URL http://authentik.notopia.localhost/application/o/token/
    - Flow `password`: token URL http://authentik.notopia.localhost/application/o/token/
- Option 2:
  - `document_OIDC`: OpenID Connect (http://authentik.notopia.localhost/application/o/api-web/.well-known/openid-configuration). Required scopes: `openid`. OpenID Connect Security Scheme

## Parameters

### Path parameters

| Name | Type | Required | Description |
| --- | --- | --- | --- |
| `workspaceId` | `string<uuid>` | Yes |  |

## Request body

Required.

Content type: `application/json`

Type: `object` (schema `document_WorkspaceExportContentRequest`).

- `noteIds` (`array<string<uuid>>`, required): Distinct note IDs in the order they should be returned. Constraints: minItems: 1, maxItems: 16.

Example:

```json
{
  "noteIds": [
    "123e4567-e89b-12d3-a456-426614174000"
  ]
}
```

## Responses

### 200

Content in request order; null indicates no committed revision

Content type: `application/json`

Type: `object` (schema `document_WorkspaceExportContent`).

- `attachmentBaseUrl` (`string`, required): Example: `https://objects.example.com/notopia/document-attachments/`.
- `notes` (`array<object>`, required)
  - `noteId` (`string<uuid>`, required): Example: `01800000-0000-7000-8000-000000000002`.
  - `content` (`array<object> | null`, required): One of:
    - Option 1 (`array<object>`, schema `document_DocumentContent`): BlockNote model. Example: `[{"type":"paragraph","content":"Welcome to this demo!"},{"type":"paragraph"},{"type":"paragraph","content":[{"type":"text","text":"Blocks:","styles":{"bold":true}}]},{"type":"paragraph","content":"Paragraph"},{"type":"heading","content":"Heading"},{"id":"toggle-heading","type":"heading","props":{"isToggleable":true},"content":"Toggle Heading"},{"type":"quote","content":"Quote"},{"type":"bulletListItem","content":"Bullet List Item"},{"type":"numberedListItem","content":"Numbered List Item"},{"type":"checkListItem","content":"Check List Item"},{"id":"toggle-list-item","type":"toggleListItem","content":"Toggle List Item"},{"type":"codeBlock","props":{"language":"javascript"},"content":"console.log('Hello, world!');"},{"type":"table","content":{"type":"tableContent","rows":[{"cells":["Table Cell","Table Cell","Table Cell"]},{"cells":["Table Cell","Table Cell","Table Cell"]},{"cells":["Table Cell","Table Cell","Table Cell"]}]}},{"type":"file"},{"type":"image","props":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg","caption":"From https://interactive-examples.mdn.mozilla.net/media/cc0-images/grapefruit-slice-332-332.jpg"}},{"type":"video","props":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm","caption":"From https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm"}},{"type":"audio","props":{"url":"https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3","caption":"From https://interactive-examples.mdn.mozilla.net/media/cc0-audio/t-rex-roar.mp3"}},{"type":"paragraph"},{"type":"paragraph","content":[{"type":"text","text":"Inline Content:","styles":{"bold":true}}]},{"type":"paragraph","content":[{"type":"text","text":"Styled Text","styles":{"bold":true,"italic":true,"textColor":"red","backgroundColor":"blue"}},{"type":"text","text":" ","styles":{}},{"type":"link","content":"Link","href":"https://www.blocknotejs.org"}]},{"type":"paragraph"}]`.
    - Option 2 (`null`)

Example:

```json
{
  "attachmentBaseUrl": "https://objects.example.com/notopia/document-attachments/",
  "notes": [
    {
      "noteId": "01800000-0000-7000-8000-000000000002",
      "content": [
        {}
      ]
    }
  ]
}
```

### 400

Bad Request Error response

Content type: `application/json`

Type: `object` (schema `document_Error`).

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

Type: `object` (see schema `document_Error` above).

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

Type: `object` (see schema `document_Error` above).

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

Type: `object` (see schema `document_Error` above).

Example:

```json
{
  "code": "INTERNAL_SERVER_ERROR",
  "message": "An internal server error occurred. Please try again later",
  "more_info": "https://api.notopia.com/docs/errors/INTERNAL_SERVER_ERROR"
}
```

## Code samples

**cURL**

```bash
curl 'http://api.notopia.localhost/document/workspaces/{workspaceId}/export-content' \
  --request POST \
  --header 'Authorization: Bearer document_Oauth2' \
  --header 'Content-Type: application/json' \
  --data '{
  "noteIds": [
    "123e4567-e89b-12d3-a456-426614174000"
  ]
}'
```
