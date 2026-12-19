import { Module } from '@nestjs/common';

import { AuthorizationModule } from '../authorization/authorization.module';
import { BillingModule } from '../billing/billing.module';
import { NoteModule } from '../note/note.module';
import { SearchModule } from '../search/search.module';
import { SessionsModule } from '../sessions/sessions.module';
import { UsageService } from '../usage/usage.service';
import { AssistantOrchestrationService } from '../workflow/assistant-orchestration.service';
import { LegacyDrainGuard } from '../workflow/legacy-drain.guard';
import { WorkflowRunsModule } from '../workflow/workflow-runs.module';
import { AssistantApprovalService } from './approval/approval.service';
import { AssistantAdmissionService } from './assistant-admission.service';
import { AssistantCancellationService } from './assistant-cancellation.service';
import { AssistantResultsService } from './assistant-results.service';
import { AssistantRunsController } from './assistant-runs.controller';
import { EditorGenerationController } from './editor-generation.controller';
import { EditorGenerationService } from './editor-generation.service';
import { AiRequestContext } from './request-context';
import { RunObservationController } from './run-observation.controller';
import { RunObservationService } from './run-observation.service';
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
  controllers: [EditorGenerationController, AssistantRunsController, RunObservationController],
  providers: [
    UsageService,
    AiRequestContext,
    EditorGenerationService,
    AssistantAdmissionService,
    AssistantResultsService,
    AssistantCancellationService,
    AssistantApprovalService,
    AiStreamResponse,
    AssistantOrchestrationService,
    RunObservationService,
    LegacyDrainGuard,
  ],
  exports: [UsageService],
})
export class AiModule {}
