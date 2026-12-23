

export interface AiContinuationResultsInnerOneOf { 
  toolCallId: string;
  toolName: AiContinuationResultsInnerOneOfToolName;
  /**
   * Untrusted JSON result, validated against the pending tool before use
   */
  output: any | null;
}
  export enum AiContinuationResultsInnerOneOfToolName {
    OpenNoteForEditing = 'openNoteForEditing',
    ApplyDocumentOperations = 'applyDocumentOperations'
  };



