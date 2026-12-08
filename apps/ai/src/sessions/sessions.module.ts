import { Module } from '@nestjs/common';

import { AuthorizationModule } from '../authorization/authorization.module';
import { DatabaseModule } from '../database/database.module';
import { SessionsController } from './sessions.controller';
import { SessionsService } from './sessions.service';
import { WorkspaceDeletedController } from './workspace-deleted.controller';

@Module({
  imports: [AuthorizationModule, DatabaseModule],
  controllers: [SessionsController, WorkspaceDeletedController],
  providers: [SessionsService],
  exports: [SessionsService],
})
export class SessionsModule {}
