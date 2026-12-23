import { DocumentOperationsOutput } from './document-operations-output';


export interface ApplyDocumentOperationsResult { 
  toolCallId: string;
  toolName: ApplyDocumentOperationsResultToolName;
  output: DocumentOperationsOutput;
}
  export enum ApplyDocumentOperationsResultToolName {
    ApplyDocumentOperations = 'applyDocumentOperations'
  };



