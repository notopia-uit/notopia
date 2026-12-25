import { AiMoveNoteResultOutput } from './ai-move-note-result-output';


/**
 * Browser-reported result for one retained moveNote proposal. This does not prove to the AI backend that a mutation occurred. Move continuation handling is staged separately; the tool is not enabled for existing clients yet.
 */
export interface AiMoveNoteResult { 
  toolCallId: string;
  toolName: AiMoveNoteResultToolName;
  output: AiMoveNoteResultOutput;
}
  export enum AiMoveNoteResultToolName {
    MoveNote = 'moveNote'
  };



