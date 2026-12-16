import { AiDocumentOperationsResult } from './ai-document-operations-result';
import { AiOpenNoteResult } from './ai-open-note-result';
import { AiDocumentOperationsOutput } from './ai-document-operations-output';


/**
 * Exact browser output for a recorded pending call. The server verifies call identity, tool name, target and state; these shapes alone do not authorize use.
 */
/**
 * @type AiClientActionResult
 * Exact browser output for a recorded pending call. The server verifies call identity, tool name, target and state; these shapes alone do not authorize use.
 * @export
 */
export type AiClientActionResult = AiDocumentOperationsResult | AiOpenNoteResult;

