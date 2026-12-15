import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import { HttpUserGuard, ReqUser, type User } from '#/common';
import { AiExceptionFilter } from '#/common/ai-error';

import { AssistantApprovalService } from './approval/approval.service';
import { AssistantAdmissionService } from './assistant-admission.service';
import { AssistantCancellationService } from './assistant-cancellation.service';
import { AssistantResultsService } from './assistant-results.service';
import {
  parseClientResults,
  parseRunCancellation,
  parseRunRequest,
  parseSessionMessage,
} from './chat-request.dto';
import { AiStreamResponse } from './stream-response';

@Controller('ai/workspaces/:workspaceId/sessions/:sessionId')
@UseFilters(AiExceptionFilter)
@UseGuards(HttpUserGuard)
export class AssistantRunsController {
  constructor(
    private readonly admission: AssistantAdmissionService,
    private readonly results: AssistantResultsService,
    private readonly cancellation: AssistantCancellationService,
    private readonly response: AiStreamResponse,
    private readonly approvals: AssistantApprovalService
  ) {}

  @Post('messages')
  async legacyMessage(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Headers('x-workspace-id') headerWorkspace?: string
  ): Promise<void> {
    return this.response.respond(res, async (signal) =>
      this.admission.createRun(
        await parseSessionMessage(input),
        user.id,
        workspaceId,
        sessionId,
        signal,
        headerWorkspace
      )
    );
  }

  @Post('runs')
  async createRun(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Headers('x-workspace-id') headerWorkspace?: string
  ): Promise<void> {
    return this.response.respond(res, async (signal) => {
      const request = await parseRunRequest(input, workspaceId, sessionId);
      if (request.purpose === 'approval') {
        return this.approvals.resumeRun(request.body, user.id, signal, headerWorkspace);
      }
      return this.admission.createRun(
        request.body,
        user.id,
        workspaceId,
        sessionId,
        signal,
        headerWorkspace
      );
    });
  }

  @Post('runs/:runId/client-results')
  async submitResults(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Param('runId') runId: string,
    @Headers('x-workspace-id') headerWorkspace?: string
  ): Promise<void> {
    return this.response.respond(res, (signal) =>
      this.results.resumeRun(
        parseClientResults(input, workspaceId, sessionId, runId),
        user.id,
        signal,
        headerWorkspace
      )
    );
  }

  @Post('runs/:runId/cancel')
  @HttpCode(204)
  async cancel(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Param('runId') runId: string,
    @Headers('x-workspace-id') headerWorkspace?: string
  ): Promise<void> {
    await this.cancellation.cancelRun(
      parseRunCancellation(input, workspaceId, sessionId, runId),
      user.id,
      headerWorkspace
    );
  }
}
