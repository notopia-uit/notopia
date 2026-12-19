import { Body, Controller, DefaultValuePipe, Get, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiRunStreamApi } from '../api';
import { AiRunRequest, SubmitAiClientActionResult,  } from '../models';

@Controller()
export class AiRunStreamApiController {
  constructor(private readonly aiRunStreamApi: AiRunStreamApi) {}

  @Post('/ai/workspaces/:workspaceId/sessions/:sessionId/runs')
  createAiSessionRun(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Body() aiRunRequest: AiRunRequest, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiRunStreamApi.createAiSessionRun(workspaceId, sessionId, aiRunRequest, xWorkspaceId, request);
  }

  @Get('/ai/workspaces/:workspaceId/sessions/:sessionId/runs/:runId/events')
  observeAiRunEvents(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Param('runId') runId: string, @Headers('Last-Event-ID') lastEventID: number | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiRunStreamApi.observeAiRunEvents(workspaceId, sessionId, runId, lastEventID, request);
  }

  @Post('/ai/workspaces/:workspaceId/sessions/:sessionId/runs/:runId/client-results')
  submitAiClientActionResult(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Param('runId') runId: string, @Body() submitAiClientActionResult: SubmitAiClientActionResult, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiRunStreamApi.submitAiClientActionResult(workspaceId, sessionId, runId, submitAiClientActionResult, xWorkspaceId, request);
  }

} 