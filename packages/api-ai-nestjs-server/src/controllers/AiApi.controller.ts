import { Body, Controller, DefaultValuePipe, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiApi } from '../api';
import { AiApproval, AiCancellation, AiContinuation, StatelessAiChat,  } from '../models';

@Controller()
export class AiApiController {
  constructor(private readonly aiApi: AiApi) {}

  @Post('/ai/assistant/cancel')
  cancelAssistantTask(@Body() aiCancellation: AiCancellation, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): void | Promise<void> | Observable<void> {
    return this.aiApi.cancelAssistantTask(aiCancellation, xWorkspaceId, request);
  }

  @Post('/ai/assistant/continue')
  continueAssistantTask(@Body() aiContinuation: AiContinuation, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiApi.continueAssistantTask(aiContinuation, xWorkspaceId, request);
  }

  @Post('/ai/assistant/chat')
  streamAssistantChat(@Body() statelessAiChat: StatelessAiChat, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiApi.streamAssistantChat(statelessAiChat, xWorkspaceId, request);
  }

  @Post('/ai/editor/chat')
  streamEditorChat(@Body() statelessAiChat: StatelessAiChat, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiApi.streamEditorChat(statelessAiChat, xWorkspaceId, request);
  }

  @Post('/ai/assistant/approval')
  submitAssistantApproval(@Body() aiApproval: AiApproval, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiApi.submitAssistantApproval(aiApproval, xWorkspaceId, request);
  }

} 