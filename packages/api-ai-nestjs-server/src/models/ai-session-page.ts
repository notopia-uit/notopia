import { AiSession } from './ai-session';


export interface AiSessionPage { 
  data: Array<AiSession>;
  /**
   * Absent when no more results
   */
  nextCursor?: string;
}

