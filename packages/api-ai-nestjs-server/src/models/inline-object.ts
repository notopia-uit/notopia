import { AiRun } from './ai-run';


export interface InlineObject { 
  code: InlineObjectCode;
  message: string;
  activeRun?: AiRun;
}
  export enum InlineObjectCode {
    ActiveRunConflict = 'activeRunConflict',
    DuplicateMessageId = 'duplicateMessageId',
    StaleSessionVersion = 'staleSessionVersion',
    InvalidTaskState = 'invalidTaskState'
  };



