

/**
 * At most 512000 UTF-8 JSON bytes. The task must match the path workspace/session/run and original initiating user. No body ownership overrides or action discriminator. Repeated cancellation of the same authorized terminal run is a successful no-op; a mismatching task is rejected, never used to cancel another run.
 */
export interface CancelAiRun { 
  taskId: string;
}

