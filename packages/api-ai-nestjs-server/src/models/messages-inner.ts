

export interface MessagesInner { 
  [key: string]: any | any;


  id: string;
  role: MessagesInnerRole;
  parts: Array<any>;
}
  export enum MessagesInnerRole {
    User = 'user',
    Assistant = 'assistant'
  };



