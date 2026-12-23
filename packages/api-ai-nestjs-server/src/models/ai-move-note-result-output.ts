

export interface AiMoveNoteResultOutput { 
  /**
   * Moved only after mutation success; declined only before a mutation request
   */
  status: AiMoveNoteResultOutputStatus;
}
  export enum AiMoveNoteResultOutputStatus {
    Moved = 'moved',
    Declined = 'declined'
  };



