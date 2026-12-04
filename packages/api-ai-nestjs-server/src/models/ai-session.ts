import { AiRun } from './ai-run';


export interface AiSession { 
  id: string;
  workspaceId: string;
  /**
   * Trimmed nonblank title; deterministic first-prompt default, no model charge
   */
  title: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  /**
   * Optimistic mutation version
   */
  version: number;
  activeRun?: AiRun;
}

