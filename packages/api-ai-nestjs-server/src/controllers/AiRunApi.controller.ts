import { Body, Controller, DefaultValuePipe, Get, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiRunApi } from '../api';
import { AiRunObservation, CancelAiRun,  } from '../models';

@Controller()
export class AiRunApiController {
  constructor(private readonly aiRunApi: AiRunApi) {}

  @Post('/ai/workspaces/:workspaceId/sessions/:sessionId/runs/:runId/cancel')
  cancelAiSessionRun(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Param('runId') runId: string, @Body() cancelAiRun: CancelAiRun, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): void | Promise<void> | Observable<void> {
    return this.aiRunApi.cancelAiSessionRun(workspaceId, sessionId, runId, cancelAiRun, xWorkspaceId, request);
  }

  @Get('/ai/workspaces/:workspaceId/sessions/:sessionId/runs/:runId')
  getAiRunStatus(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Param('runId') runId: string, @Req() request: Request): AiRunObservation | Promise<AiRunObservation> | Observable<AiRunObservation> {
    return this.aiRunApi.getAiRunStatus(workspaceId, sessionId, runId, request);
  }

} 