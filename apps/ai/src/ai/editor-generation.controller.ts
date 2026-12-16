import { Body, Controller, Headers, Post, Res, UseFilters, UseGuards } from '@nestjs/common';
import type { Response } from 'express';

import { HttpUserGuard, ReqUser, type User } from '#/common';
import { AiExceptionFilter } from '#/common/ai-error';

import { parseEditorGeneration } from './chat-request.dto';
import { EditorGenerationService } from './editor-generation.service';
import { AiStreamResponse } from './stream-response';

@Controller('ai/editor')
@UseFilters(AiExceptionFilter)
@UseGuards(HttpUserGuard)
export class EditorGenerationController {
  constructor(
    private readonly editor: EditorGenerationService,
    private readonly response: AiStreamResponse
  ) {}

  @Post('generations')
  async generate(
    @Body() input: unknown,
    @ReqUser() user: User,
    @Res() res: Response,
    @Headers('x-workspace-id') headerWorkspace?: string
  ): Promise<void> {
    return this.response.respond(res, async (signal) =>
      this.editor.stream(await parseEditorGeneration(input), user.id, signal, headerWorkspace)
    );
  }
}
