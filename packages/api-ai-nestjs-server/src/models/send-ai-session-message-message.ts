import { SendAiSessionMessageMessagePartsInner } from './send-ai-session-message-message-parts-inner';


export interface SendAiSessionMessageMessage { 
  id: string;
  role: SendAiSessionMessageMessageRole;
  /**
   * Must contain at least one nonblank text part
   */
  parts: Array<SendAiSessionMessageMessagePartsInner>;
}
  export enum SendAiSessionMessageMessageRole {
    User = 'user'
  };



