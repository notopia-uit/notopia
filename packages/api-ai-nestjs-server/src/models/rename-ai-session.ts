

export interface RenameAiSession { 
  /**
   * Trimmed nonblank title; deterministic first-prompt default, no model charge
   */
  title: string;
  /**
   * Optimistic mutation version
   */
  version: number;
}

