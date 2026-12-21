import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { AiApproval, AiCancellation, AiContinuation, StatelessAiChat,  } from '../models';


@Injectable()
export abstract class AiApi {

  abstract cancelAssistantTask(aiCancellation: AiCancellation, xWorkspaceId: string | undefined,  request: Request): void | Promise<void> | Observable<void>;


  abstract continueAssistantTask(aiContinuation: AiContinuation, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;


  abstract streamAssistantChat(statelessAiChat: StatelessAiChat, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;


  abstract streamEditorChat(statelessAiChat: StatelessAiChat, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;


  abstract submitAssistantApproval(aiApproval: AiApproval, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;

} 