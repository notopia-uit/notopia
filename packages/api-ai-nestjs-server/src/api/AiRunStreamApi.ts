import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { SendAiSessionMessage, SubmitAiClientActionResult,  } from '../models';


@Injectable()
export abstract class AiRunStreamApi {

  abstract createAiSessionRun(workspaceId: string, sessionId: string, sendAiSessionMessage: SendAiSessionMessage, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;


  abstract submitAiClientActionResult(workspaceId: string, sessionId: string, runId: string, submitAiClientActionResult: SubmitAiClientActionResult, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;

} 