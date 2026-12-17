import { Module } from '@nestjs/common';

import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { WorkflowRunsModule } from '../workflow/workflow-runs.module';
import { SessionRunsService } from './session-runs.service';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { WorkspaceDeletedController } from './workspace-deleted.controller';

@Module({
  imports: [AuthorizationModule, DatabaseModule, WorkflowRunsModule],
  controllers: [SessionsController, WorkspaceDeletedController],
  providers: [SessionsService, SessionRunsService],
  exports: [SessionsService, SessionRunsService],
})
export class SessionsModule {}
