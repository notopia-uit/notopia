import { AiAttachedNotePartData } from './ai-attached-note-part-data';


export interface AiAttachedNotePart { 
  type: AiAttachedNotePartType;
  data: AiAttachedNotePartData;
}
  export enum AiAttachedNotePartType {
    DataAttachedNote = 'data-attached-note'
  };



