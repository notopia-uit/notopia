---
order: 2
authorship:
  - ai
---

# AI service class diagram

This diagram shows selected classes, methods and relationships from `apps/ai`;
it is not an exhaustive representation. `AiController` delegates to `AiService`,
which coordinates authorization, usage, search and assistant tasks. Session and
run services use TypeORM `DataSource` and `EntityManager` directly, without a
separate repository class.

Entity relationships represent database foreign keys, not necessarily TypeORM
relation properties. A message belongs to a run in the same session.

```plantuml
@startuml
!$rosewater = "#dc8a78"
!$flamingo = "#dd7878"
!$mauve = "#8839ef"
!$green = "#40a02b"
!$sky = "#04a5e5"
!$lavender = "#7287fd"
!$subtext0 = "#6c6f85"
!$surface1 = "#bcc0cc"
!$surface0 = "#ccd0da"
!$base = "#eff1f5"

skinparam backgroundColor $base
skinparam shadowing false
skinparam roundcorner 16
skinparam ArrowColor $subtext0
skinparam class {
  BackgroundColor $base
  BorderColor $surface1
  HeaderBackgroundColor $surface0
}
top to bottom direction

class AiController <<(C, $mauve) Controller>> {
  +editorChat()
  +assistantChat()
  +sessionChat()
  +continueAssistant()
  +approveAssistant()
  +cancelAssistant()
}
class AiService <<(C, $rosewater) Service>> {
  +streamBlockNoteChat()
  +streamAssistantChat()
  +streamSessionRequest()
  +continueAssistantTask()
  +submitAssistantApproval()
  +cancelAssistantTask()
}
class AssistantTaskService <<(C, $rosewater) Service>> {
  +create()
  +suspend()
  +claim()
  +finish()
}
class UsageService <<(C, $rosewater) Service>> {
  +throttle()
  +reserve()
  +acquireContinuationLease()
}
class NoteService <<(C, $rosewater) Service>> {
  +getNote()
  +getNoteWorkspace()
  +getWorkspaceTree()
}
class SearchService <<(C, $rosewater) Service>> {
  +searchNotes()
  +readIndexedNoteContent()
}
class AuthorizationService <<(C, $rosewater) Service>> {
  +permissions()
  +canRead()
}
class BillingService <<(C, $rosewater) Service>> {
  +monthlyCredits()
  +requiredPlan()
}
class SessionsController <<(C, $mauve) Controller>> {
  +createAiSession()
  +listAiSessions()
  +getAiSession()
  +listAiSessionMessages()
  +renameAiSession()
  +deleteAiSession()
}
class WorkspaceDeletedController <<(C, $mauve) Controller>> {
  +onWorkspaceDeleted()
}
class SessionsService <<(C, $rosewater) Service>> {
  +authorize()
  +create()
  +get()
  +list()
  +messages()
  +rename()
  +delete()
  +purgeWorkspace()
}
class SessionRunsService <<(C, $rosewater) Service>> {
  +admit()
  +history()
  +checkpoint()
  +resume()
  +reconcile()
}
class DataSource <<(C, $sky) TypeORM>>
class EntityManager <<(C, $sky) TypeORM>>
interface CreateAiSession <<(Q, $lavender) Request>>
interface AiSession <<(R, $green) Response>>
SessionsController --> SessionsService
SessionsController ..> CreateAiSession : body
SessionsController ..> AiSession : returns
WorkspaceDeletedController --> SessionsService
SessionsService --> AuthorizationService
SessionsService --> SessionRunsService
SessionsService --> DataSource
SessionRunsService --> DataSource
DataSource ..> EntityManager
class AiSessionEntity <<(C, $sky) Entity>> {
  +id: string
  +workspaceId: string
  +title: string
  +createdBy: string
  +lastActivityAt: Date
  +version: number
}
class AiRunEntity <<(C, $sky) Entity>> {
  +id: string
  +sessionId: string
  +requestedBy: string
  +status: AiRunStatus
  +leaseExpiresAt: Date
  +revision: number
}
class AiMessageEntity <<(C, $sky) Entity>> {
  +id: string
  +sessionId: string
  +runId: string
  +messageId: string
  +sequence: number
  +role: AiMessageRole
  +parts: Record[]
}
enum AiRunStatus <<(E, $flamingo) Enum>>
enum AiMessageRole <<(E, $flamingo) Enum>>

EntityManager ..> AiSessionEntity
EntityManager ..> AiRunEntity
EntityManager ..> AiMessageEntity
AiSessionEntity "1" -- "0..*" AiRunEntity : sessionId
AiSessionEntity "1" -- "0..*" AiMessageEntity : sessionId
AiRunEntity "1" -- "0..*" AiMessageEntity : sessionId, runId
AiRunEntity ..> AiRunStatus
AiMessageEntity ..> AiMessageRole
AiController --> AiService
AiService --> AssistantTaskService
AiService --> SessionRunsService
AiService --> SessionsService
AiService --> UsageService
AssistantTaskService --> UsageService
AiService --> NoteService
AiService --> SearchService
AiService --> AuthorizationService
AiService --> BillingService
@enduml
```

<!-- diagram id="class-diagram-ai" -->
