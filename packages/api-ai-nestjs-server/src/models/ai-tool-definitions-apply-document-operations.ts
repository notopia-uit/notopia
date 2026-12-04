import { AiToolDefinitionsApplyDocumentOperationsInputSchema } from './ai-tool-definitions-apply-document-operations-input-schema';


export interface AiToolDefinitionsApplyDocumentOperations { 
  description?: string;
  inputSchema: AiToolDefinitionsApplyDocumentOperationsInputSchema;
  outputSchema: { [key: string]: any; };
}

