import { AiRun } from './ai-run';


/**
 * Persisted display history, not executable client instructions. Server validates versioned AI SDK UIMessage parts before model conversion. Credentials, continuation tokens and live document snapshots are excluded. Partial output remains visible with its run outcome; displaying history must not execute tools.
 */
export interface AiMessage { 
  /**
   * Internal durable row ID, distinct from the opaque AI SDK messageId
   */
  id: string;
  messageId: string;
  sessionId: string;
  runId: string;
  run: AiRun;
  /**
   * Unique monotonic per-session ordering, not a timestamp
   */
  sequence: number;
  role: AiMessageRole;
  /**
   * Required for user messages, derived from gateway identity; absent for assistant
   */
  authorUserId?: string;
  /**
   * Sanitized, versioned UIMessage parts, including text, tools and attached-note data
   */
  parts: Array<{ [key: string]: any; }>;
  schemaVersion: AiMessageSchemaVersion;
  createdAt: string;
}
  export enum AiMessageRole {
    User = 'user',
    Assistant = 'assistant'
  };
  export enum AiMessageSchemaVersion {
    NUMBER_1 = 1
  };



