import { AiMessage } from './ai-message';
import { AiRun } from './ai-run';


export interface AiRunObservation { 
  run: AiRun;
  revision: number;
  /**
   * Always true. Replayed observations never authorize browser execution or approval.
   */
  displayOnly: boolean;
  messages: Array<AiMessage>;
}

