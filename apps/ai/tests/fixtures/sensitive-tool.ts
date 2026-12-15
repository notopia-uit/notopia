import { tool } from 'ai';
import { z } from 'zod';

export function sensitiveProof(execute: (input: { value: string }) => Promise<{ value: string }>) {
  return tool({
    description: 'Deterministic test-only backend action; no product mutation.',
    inputSchema: z.object({ value: z.string() }),
    needsApproval: true,
    execute,
  });
}
