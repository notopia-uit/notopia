import { Injectable } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CreateEditorGeneration,  } from '../models';


@Injectable()
export abstract class AiEditorStreamApi {

  abstract createAiEditorGeneration(createEditorGeneration: CreateEditorGeneration, xWorkspaceId: string | undefined,  request: Request): string | Promise<string> | Observable<string>;

} 