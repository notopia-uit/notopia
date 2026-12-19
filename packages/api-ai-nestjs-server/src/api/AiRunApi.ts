import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { AiRunObservation, CancelAiRun,  } from '../models';


@Injectable()
export abstract class AiRunApi {

  abstract cancelAiSessionRun(workspaceId: string, sessionId: string, runId: string, cancelAiRun: CancelAiRun, xWorkspaceId: string | undefined,  request: Request): void | Promise<void> | Observable<void>;


  abstract getAiRunStatus(workspaceId: string, sessionId: string, runId: string,  request: Request): AiRunObservation | Promise<AiRunObservation> | Observable<AiRunObservation>;

} 