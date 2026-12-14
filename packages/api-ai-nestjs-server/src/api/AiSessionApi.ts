import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { AiMessagePage, AiSession, AiSessionPage, CreateAiSession, RenameAiSession,  } from '../models';


@Injectable()
export abstract class AiSessionApi {

  abstract createAiSession(workspaceId: string, createAiSession: CreateAiSession,  request: Request): AiSession | Promise<AiSession> | Observable<AiSession>;


  abstract deleteAiSession(workspaceId: string, sessionId: string,  request: Request): void | Promise<void> | Observable<void>;


  abstract getAiSession(workspaceId: string, sessionId: string,  request: Request): AiSession | Promise<AiSession> | Observable<AiSession>;


  abstract listAiSessionMessages(workspaceId: string, sessionId: string, cursor: string | undefined, limit: number | undefined,  request: Request): AiMessagePage | Promise<AiMessagePage> | Observable<AiMessagePage>;


  abstract listAiSessions(workspaceId: string, cursor: string | undefined, limit: number | undefined,  request: Request): AiSessionPage | Promise<AiSessionPage> | Observable<AiSessionPage>;


  abstract renameAiSession(workspaceId: string, sessionId: string, renameAiSession: RenameAiSession,  request: Request): AiSession | Promise<AiSession> | Observable<AiSession>;

} 