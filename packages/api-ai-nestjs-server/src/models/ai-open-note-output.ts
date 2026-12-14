

export interface AiOpenNoteOutput { 
  /**
   * Must equal the server-recorded editing target
   */
  noteId: string;
  /**
   * Must be true; false is not a successful open result
   */
  ready: boolean;
}

