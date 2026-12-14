import { Body, Controller, DefaultValuePipe, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiApi } from '../api';
import { StreamAiRequest,  } from '../models';

@Controller()
export class AiApiController {
  constructor(private readonly aiApi: AiApi) {}

  @Post('/ai')
  streamAi(@Body() streamAiRequest: StreamAiRequest, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiApi.streamAi(streamAiRequest, xWorkspaceId, request);
  }

} 