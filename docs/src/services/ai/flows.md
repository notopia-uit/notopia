---
authorship:
  - ai
---

# AI service flows

These flows describe the implementation behind the [AI service overview](./). The browser
reaches AI through Traefik; the model never receives authority to select the billing workspace
or directly edit a document.

## Initial generation and accounting

```mermaid
sequenceDiagram
    actor User
    participant Browser
    participant Gateway as Traefik
    participant AI as AI service
    participant Auth as Authorization and note gRPC
    participant Billing as Billing gRPC
    participant Redis
    participant Model as Model provider

    User->>Browser: Submit prompt
    Browser->>Gateway: POST session/runs with one user message
    Gateway->>AI: Forward authenticated user ID
    AI->>AI: Validate request and final user prompt
    AI->>Redis: Throttle user
    AI->>Auth: Resolve workspace and check permissions
    AI->>Billing: Fetch monthly workspace allowance
    AI->>Redis: Reserve credit and stream lease; deduplicate message ID
    AI->>Redis: Mark reservation started
    AI->>AI: Start/bind one durable Workflow execution
    AI->>Model: Execute a bounded generation segment
    AI-->>Browser: AI SDK UI-message stream
    AI->>Redis: Release stream lease
```

Context can be a workspace ID, a note ID, or `X-Workspace-Id`. A note ID is resolved
using the requesting user; conflicting contexts are rejected. Without context, exactly
one accessible workspace is required. Read permission is required before billing, and
client editing definitions require write permission.

The reservation covers one admitted generation, including all continuations.
Unknown or started durable reservations are not automatically retried or refunded.
The charge remains on provider error, timeout or disconnect. Duplicate user message
IDs within the user/workspace/month return `409`, not a replay. Usage resets at the first
of the month in UTC. Errors before streaming are JSON; after headers they are safe stream
error parts.

## Search and indexed reads

```mermaid
sequenceDiagram
    participant Model
    participant AI as AI server tool
    participant Auth as Authorization gRPC
    participant Search as Meilisearch
    participant Note as Note gRPC

    Model->>AI: searchNotes or readIndexedNoteContent
    AI->>Auth: Recheck workspace read access
    alt Search
        AI->>Search: Query within validated workspace
        Search-->>AI: Candidate hits
        AI->>Note: Check each note and its workspace for user
    else Indexed content read
        AI->>Note: Check note and workspace for user
        AI->>Search: Read bounded indexed content
    end
    AI-->>Model: Authorized results
```

Unavailable, trashed, or out-of-workspace notes are not returned as usable results.
Indexed content is committed content and may be stale or truncated. `getNote` supplies
metadata rather than live content. Tool errors are sanitized before reaching the model.

## Assistant editing handoff

```mermaid
sequenceDiagram
    actor User
    participant Browser
    participant AI as AI service
    participant Auth as Authorization and note gRPC
    participant World as Workflow storage
    participant Model as Model provider
    participant Doc as Document session

    User->>Browser: Ask to edit a note
    Browser->>AI: Start assistant task
    AI->>Model: Generate with workspace tools
    Model-->>AI: openNoteForEditing(noteId)
    AI->>Auth: Check read/write, note and workspace
    AI->>World: Persist private wait and exact pending context
    AI-->>Browser: Authorized call and trusted application binding
    Browser->>Doc: Open and synchronize authorized editor
    Browser->>AI: POST client-results with result and live document state
    AI->>AI: Validate exact pending results
    AI->>Auth: Recheck editing target
    AI->>World: Deliver to the private one-consumption hook
    Note over AI: Acquire Redis execution lease, no new monthly debit
    AI->>Model: Resume with retained transcript
    Model-->>AI: applyDocumentOperations
    AI->>World: Persist next wait and pending operation
    AI-->>Browser: Operation on the original live attachment
    Browser->>Doc: Apply suggested operations in editor fork
    Browser->>AI: Continue with operation result
    AI->>Model: Resume or complete task
    User->>Browser: Accept or Discard suggestions
    opt Accepted changes should become a revision
        User->>Browser: Commit separately
    end
```

The diagram shows a typical edit; a task can finish without a client handoff or repeat
continuations. The browser waits for an authenticated synchronized session before returning
live state. Hocuspocus enforces document authorization. Accept merges suggestions, Discard
preserves collaborator changes, and Commit creates a revision; automatic commits depend on
workspace plan and settings.

Each continuation is bound to the task owner, workspace, and recorded calls. The server
retains the transcript and validates results rather than accepting replacement history.
Continuations recheck access and acquire rate/concurrency capacity, but do not recheck
billing or spend another monthly credit. The original deadline and cumulative model-step
budget remain in force. Stop persists an application fence before notifying the
Workflow; the active provider/tool branch settles before releasing capacity.
Disconnect only detaches the reader. Reconnect snapshots and saved history are
display-only, never a queue of browser effects.

Native sensitive-tool approval uses the same session `POST /runs` with one
`{runId, taskId, approvalId, approved}` decision. The server checks the initiating
user, live access, exact stored call and original deadline before private hook
delivery. Approval is not editor Accept, and neither is Commit. No sensitive
product mutation is registered by this stage.
