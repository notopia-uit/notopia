

export interface AiContinuationResultsInner { 
  toolCallId: string;
  toolName: AiContinuationResultsInnerToolName;
  /**
   * Untrusted JSON result, validated against the pending tool before use
   */
  output: any | null;
}
  export enum AiContinuationResultsInnerToolName {
    OpenNoteForEditing = 'openNoteForEditing',
    ApplyDocumentOperations = 'applyDocumentOperations'
  };



