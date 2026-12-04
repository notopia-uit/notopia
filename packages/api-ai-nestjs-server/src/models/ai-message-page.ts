import { AiMessage } from './ai-message';


export interface AiMessagePage { 
  data: Array<AiMessage>;
  /**
   * Absent when no more results
   */
  nextCursor?: string;
}

