

export interface OpenNoteForEditingOutput { 
  noteId: string;
  /**
   * Must be true; the browser editor is ready for this note
   */
  ready: boolean;
}

