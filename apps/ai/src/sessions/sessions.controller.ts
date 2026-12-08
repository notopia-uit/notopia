import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AiSessionApi } from '@notopia-uit/api-ai-nestjs-server/api';
import type { CreateAiSession, RenameAiSession } from '@notopia-uit/api-ai-nestjs-server/models';

import type { User } from '../common/user';
import { HttpUserGuard } from '../common/user.guard';
import { createSessionSchema, parseSessionInput, renameSessionSchema } from './session-request';
import { SessionsService } from './sessions.service';

type AuthenticatedRequest = Parameters<AiSessionApi['getAiSession']>[2] & { user: User };

@Controller('ai/workspaces/:workspaceId/sessions')
@UseGuards(HttpUserGuard)
export class SessionsController implements AiSessionApi {
  constructor(private readonly sessions: SessionsService) {}

  @Post()
  createAiSession(
    @Param('workspaceId') workspaceId: string,
    @Body() body: CreateAiSession,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseSessionInput(createSessionSchema, body);
    return this.sessions.create(request.user.id, workspaceId, input);
  }

  @Get()
  listAiSessions(
    @Param('workspaceId') workspaceId: string,
    @Query('cursor') cursor: string | undefined,
    @Query('limit') limit: number | undefined,
    @Req() request: AuthenticatedRequest
  ) {
    return this.sessions.list(request.user.id, workspaceId, cursor, limit);
  }

  @Get(':sessionId')
  getAiSession(
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Req() request: AuthenticatedRequest
  ) {
    return this.sessions.get(request.user.id, workspaceId, sessionId);
  }

  @Get(':sessionId/messages')
  listAiSessionMessages(
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Query('cursor') cursor: string | undefined,
    @Query('limit') limit: number | undefined,
    @Req() request: AuthenticatedRequest
  ) {
    return this.sessions.messages(request.user.id, workspaceId, sessionId, cursor, limit);
  }

  @Patch(':sessionId')
  renameAiSession(
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Body() body: RenameAiSession,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseSessionInput(renameSessionSchema, body);
    return this.sessions.rename(request.user.id, workspaceId, sessionId, input);
  }

  @Delete(':sessionId')
  @HttpCode(204)
  deleteAiSession(
    @Param('workspaceId') workspaceId: string,
    @Param('sessionId') sessionId: string,
    @Req() request: AuthenticatedRequest
  ) {
    return this.sessions.delete(request.user.id, workspaceId, sessionId);
  }
}
