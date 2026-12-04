import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { StreamAiRequest,  } from '../models';


@Injectable()
export abstract class AiApi {

  abstract streamAi(streamAiRequest: StreamAiRequest, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;

} 