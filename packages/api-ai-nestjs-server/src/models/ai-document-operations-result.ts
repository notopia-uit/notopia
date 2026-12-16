import { AiDocumentOperationsOutput } from './ai-document-operations-output';


export interface AiDocumentOperationsResult { 
  toolCallId: string;
  toolName: AiDocumentOperationsResultToolName;
  output: AiDocumentOperationsOutput;
}
  export enum AiDocumentOperationsResultToolName {
    ApplyDocumentOperations = 'applyDocumentOperations'
  };



