

export interface StatelessAiChatMessagesInner { 
  [key: string]: any | any;


  id: string;
  role: StatelessAiChatMessagesInnerRole;
  parts: Array<any>;
}
  export enum StatelessAiChatMessagesInnerRole {
    User = 'user',
    Assistant = 'assistant'
  };



