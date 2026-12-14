import { Body, Controller, DefaultValuePipe, Post, Param, ParseIntPipe, ParseFloatPipe, Query, Req } from '@nestjs/common';
import { Observable } from 'rxjs';
import { Cookies, Headers } from '../decorators';
import { AiEditorStreamApi } from '../api';
import { CreateEditorGeneration,  } from '../models';

@Controller()
export class AiEditorStreamApiController {
  constructor(private readonly aiEditorStreamApi: AiEditorStreamApi) {}

  @Post('/ai/editor/generations')
  createAiEditorGeneration(@Body() createEditorGeneration: CreateEditorGeneration, @Headers('X-Workspace-Id') xWorkspaceId: string | undefined, @Req() request: Request): string | Promise<string> | Observable<string> {
    return this.aiEditorStreamApi.createAiEditorGeneration(createEditorGeneration, xWorkspaceId, request);
  }

} 