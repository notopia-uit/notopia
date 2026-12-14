import { Body, Controller, DefaultValuePipe, Delete, Get, Patch, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiSessionApi } from '../api';
import { AiMessagePage, AiSession, AiSessionPage, CreateAiSession, RenameAiSession,  } from '../models';

@Controller()
export class AiSessionApiController {
  constructor(private readonly aiSessionApi: AiSessionApi) {}

  @Post('/ai/workspaces/:workspaceId/sessions')
  createAiSession(@Param('workspaceId') workspaceId: string, @Body() createAiSession: CreateAiSession, @Req() request: Request): AiSession | Promise<AiSession> | Observable<AiSession> {
    return this.aiSessionApi.createAiSession(workspaceId, createAiSession, request);
  }

  @Delete('/ai/workspaces/:workspaceId/sessions/:sessionId')
  deleteAiSession(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Req() request: Request): void | Promise<void> | Observable<void> {
    return this.aiSessionApi.deleteAiSession(workspaceId, sessionId, request);
  }

  @Get('/ai/workspaces/:workspaceId/sessions/:sessionId')
  getAiSession(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Req() request: Request): AiSession | Promise<AiSession> | Observable<AiSession> {
    return this.aiSessionApi.getAiSession(workspaceId, sessionId, request);
  }

  @Get('/ai/workspaces/:workspaceId/sessions/:sessionId/messages')
  listAiSessionMessages(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Query('cursor') cursor: string | undefined, @Query('limit', new DefaultValuePipe(20)) limit: number | undefined, @Req() request: Request): AiMessagePage | Promise<AiMessagePage> | Observable<AiMessagePage> {
    return this.aiSessionApi.listAiSessionMessages(workspaceId, sessionId, cursor, limit, request);
  }

  @Get('/ai/workspaces/:workspaceId/sessions')
  listAiSessions(@Param('workspaceId') workspaceId: string, @Query('cursor') cursor: string | undefined, @Query('limit', new DefaultValuePipe(20)) limit: number | undefined, @Req() request: Request): AiSessionPage | Promise<AiSessionPage> | Observable<AiSessionPage> {
    return this.aiSessionApi.listAiSessions(workspaceId, cursor, limit, request);
  }

  @Patch('/ai/workspaces/:workspaceId/sessions/:sessionId')
  renameAiSession(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Body() renameAiSession: RenameAiSession, @Req() request: Request): AiSession | Promise<AiSession> | Observable<AiSession> {
    return this.aiSessionApi.renameAiSession(workspaceId, sessionId, renameAiSession, request);
  }

} 