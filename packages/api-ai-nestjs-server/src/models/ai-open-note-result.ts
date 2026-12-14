import { AiOpenNoteOutput } from './ai-open-note-output';


export interface AiOpenNoteResult { 
  toolCallId: string;
  toolName: AiOpenNoteResultToolName;
  output: AiOpenNoteOutput;
}
  export enum AiOpenNoteResultToolName {
    OpenNoteForEditing = 'openNoteForEditing'
  };



