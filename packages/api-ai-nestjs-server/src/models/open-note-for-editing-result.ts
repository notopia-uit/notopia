import { OpenNoteForEditingOutput } from './open-note-for-editing-output';


export interface OpenNoteForEditingResult { 
  toolCallId: string;
  toolName: OpenNoteForEditingResultToolName;
  output: OpenNoteForEditingOutput;
}
  export enum OpenNoteForEditingResultToolName {
    OpenNoteForEditing = 'openNoteForEditing'
  };



