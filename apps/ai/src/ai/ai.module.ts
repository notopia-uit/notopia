import { Module } from '@nestjs/common';

import { AuthorizationModule } from '../authorization/authorization.module';
import { BillingModule } from '../billing/billing.module';
import { NoteModule } from '../note/note.module';
import { SearchModule } from '../search/search.module';
import { SessionsModule } from '../sessions/sessions.module';
import { AssistantTaskService } from '../usage/assistant-task.service';
import { UsageService } from '../usage/usage.service';
import { AssistantOrchestrationService } from '../workflow/assistant-orchestration.service';
import { WorkflowRunsModule } from '../workflow/workflow-runs.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { AssistantApprovalService } from './approval/approval.service';
import { AssistantAdmissionService } from './assistant-admission.service';
import { AssistantCancellationService } from './assistant-cancellation.service';
import { AssistantResultsService } from './assistant-results.service';
import { AssistantRunsController } from './assistant-runs.controller';
import { AssistantRuntime } from './assistant-runtime';
import { EditorGenerationController } from './editor-generation.controller';
import { EditorGenerationService } from './editor-generation.service';
import { AiRequestContext } from './request-context';
import { AiStreamResponse } from './stream-response';

@Module({
  imports: [
    NoteModule,
    SearchModule,
    AuthorizationModule,
    BillingModule,
    SessionsModule,
    WorkflowRunsModule,
  ],
  controllers: [AiController, EditorGenerationController, AssistantRunsController],
  providers: [
    AiService,
    UsageService,
    AssistantTaskService,
    AiRequestContext,
    EditorGenerationService,
    AssistantAdmissionService,
    AssistantResultsService,
    AssistantCancellationService,
    AssistantRuntime,
    AssistantApprovalService,
    AiStreamResponse,
    AssistantOrchestrationService,
  ],
  exports: [AiService, UsageService],
})
export class AiModule {}
