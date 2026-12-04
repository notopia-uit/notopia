import { Body, Controller, DefaultValuePipe, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiSessionStreamApi } from '../api';
import { SendAiSessionMessage,  } from '../models';

@Controller()
export class AiSessionStreamApiController {
  constructor(private readonly aiSessionStreamApi: AiSessionStreamApi) {}

  @Post('/ai/workspaces/:workspaceId/sessions/:sessionId/messages')
  sendAiSessionMessage(@Param('workspaceId') workspaceId: string, @Param('sessionId') sessionId: string, @Body() sendAiSessionMessage: SendAiSessionMessage, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiSessionStreamApi.sendAiSessionMessage(workspaceId, sessionId, sendAiSessionMessage, request);
  }

} 