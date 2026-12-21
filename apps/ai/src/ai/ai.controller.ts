import {
  Body,
  Controller,
  Headers,
  Inject,
  Post,
  Param,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { pipeUIMessageStreamToResponse } from 'ai';
import type { Response } from 'express';

import { HttpUserGuard, ReqUser, type User } from '#/common';
import { AiError, AiExceptionFilter } from '#/common/ai-error';
import { usageConfig } from '#/config.factory';

import { AiService } from './ai.service';
import {
  parseAssistantApproval,
  parseAssistantCancellation,
  parseAssistantContinuation,
  parseChatRequest,
  parseSessionMessage,
} from './chat-request.dto';

@Controller('ai')
@UseFilters(AiExceptionFilter)
export class AiController {
  constructor(
    private readonly aiService: AiService,
    @Inject(usageConfig.KEY) private readonly config: ConfigType<typeof usageConfig>
  ) {}

  @Post('editor/chat')
  @UseGuards(HttpUserGuard)
  async editorChat(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') workspaceId?: string
  ): Promise<void> {
    return this.respond(res, async (signal) =>
      this.aiService.streamBlockNoteChat(
        await parseChatRequest(input),
        user.id,
        signal,
        workspaceId
      )
    );
  }

  @Post('assistant/chat')
  @UseGuards(HttpUserGuard)
  async assistantChat(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') workspaceId?: string
  ): Promise<void> {
    return this.respond(res, async (signal) =>
      this.aiService.streamAssistantChat(
        await parseChatRequest(input),
        user.id,
        signal,
        workspaceId
      )
    );
  }

  @Post('assistant/continue')
  @UseGuards(HttpUserGuard)
  async continueAssistant(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') workspaceId?: string
  ): Promise<void> {
    return this.respond(res, async (signal) =>
      this.aiService.continueAssistantTask(
        await parseAssistantContinuation(input),
        user.id,
        signal,
        workspaceId
      )
    );
  }

  @Post('assistant/cancel')
  @UseGuards(HttpUserGuard)
  async cancelAssistant(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') workspaceId?: string
  ): Promise<void> {
    await this.aiService.cancelAssistantTask(
      await parseAssistantCancellation(input),
      user.id,
      workspaceId
    );
    res.status(204).end();
  }

  @Post('assistant/approval')
  @UseGuards(HttpUserGuard)
  async approveAssistant(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') workspaceId?: string
  ): Promise<void> {
    return this.respond(res, async (signal) =>
      this.aiService.submitAssistantApproval(
        await parseAssistantApproval(input),
        user.id,
        signal,
        workspaceId
      )
    );
  }

  @Post('workspaces/:workspaceId/sessions/:sessionId/messages')
  @UseGuards(HttpUserGuard)
  async sessionChat(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Headers('x-workspace-id') headerWorkspace?: string
  ): Promise<void> {
    return this.respond(res, async (signal) =>
      this.aiService.streamSessionRequest(
        await parseSessionMessage(input),
        user.id,
        workspaceId,
        sessionId,
        signal,
        headerWorkspace
      )
    );
  }

  private async respond(
    res: Response,
    generate: (signal: AbortSignal) => ReturnType<AiService['streamAssistantChat']>
  ) {
    const abort = new AbortController();
    const timer = setTimeout(
      () => abort.abort(new AiError(504, 'aiRequestTimeout', 'The AI request timed out.')),
      this.config.timeoutMs
    );
    const close = () => {
      clearTimeout(timer);
      if (!res.writableFinished) abort.abort();
    };
    res.once('close', close);
    try {
      const stream = await generate(abort.signal);
      if (abort.signal.aborted) {
        await stream.cancel();
        return;
      }
      await pipeUIMessageStreamToResponse({ response: res, stream });
    } finally {
      clearTimeout(timer);
      res.off('close', close);
    }
  }
}
