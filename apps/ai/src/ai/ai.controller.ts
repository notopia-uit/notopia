import { Body, Controller, Headers, Post, Res, UseFilters, UseGuards } from '@nestjs/common';
import type { Response } from 'express';

import { HttpUserGuard, ReqUser, type User } from '#/common';
import { AiExceptionFilter } from '#/common/ai-error';

import { AiService } from './ai.service';
import { parseAiRequest } from './chat-request.dto';
import { AiStreamResponse } from './stream-response';

@Controller('ai')
@UseFilters(AiExceptionFilter)
export class AiController {
  constructor(
    private readonly aiService: AiService,
    private readonly response: AiStreamResponse
  ) {}

  @Post()
  @UseGuards(HttpUserGuard)
  async chat(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') workspaceId?: string
  ): Promise<void> {
    return this.response.respond(res, async (signal) =>
      this.aiService.streamRequest(await parseAiRequest(input), user.id, signal, workspaceId)
    );
  }
}
