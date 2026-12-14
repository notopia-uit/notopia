import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { SendAiSessionMessage,  } from '../models';


@Injectable()
export abstract class AiSessionStreamApi {

  abstract sendAiSessionMessage(workspaceId: string, sessionId: string, sendAiSessionMessage: SendAiSessionMessage,  request: Request): string | Promise<string> | Observable<string>;

} 