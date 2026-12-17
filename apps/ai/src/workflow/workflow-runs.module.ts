import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module';
import { RunBindingService } from './run-binding.service';
import { RunReconciliationService } from './run-reconciliation.service';
import { WorkflowExecutionService } from './workflow-execution.service';

@Module({
  imports: [DatabaseModule],
  providers: [WorkflowExecutionService, RunBindingService, RunReconciliationService],
  exports: [RunBindingService, RunReconciliationService],
})
export class WorkflowRunsModule {}
