import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CancelAiRun,  } from '../models';


@Injectable()
export abstract class AiRunApi {

  abstract cancelAiSessionRun(workspaceId: string, sessionId: string, runId: string, cancelAiRun: CancelAiRun, xWorkspaceId: string | undefined,  request: Request): void | Promise<void> | Observable<void>;

} 