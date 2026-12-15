import { describe, expect, it, vi } from 'vitest';

import { approvalPolicy } from '../src/ai/approval/approval-policy';
import { AssistantTaskService } from '../src/usage/assistant-task.service';
import type { UsageService } from '../src/usage/usage.service';

describe('approval state boundary', () => {
  it('keeps reads automatic and browser actions separate from sensitive backend approval', () => {
    const sensitive = new Set(['sensitiveProof', 'getNote', 'openNoteForEditing']);
    expect(approvalPolicy('getNote', sensitive)).toBe('automatic');
    expect(approvalPolicy('readIndexedNoteContent', sensitive)).toBe('automatic');
    expect(approvalPolicy('openNoteForEditing', sensitive)).toBe('browser');
    expect(approvalPolicy('applyDocumentOperations', sensitive)).toBe('browser');
    expect(approvalPolicy('sensitiveProof', sensitive)).toBe('approval');
    expect(approvalPolicy('sensitiveProof', new Set())).toBe('automatic');
  });

  it('bounds previews, original input and steps before storage; never truncates the original input', async () => {
    const usage = { eval: vi.fn() };
    const tasks = new AssistantTaskService(usage as unknown as UsageService);
    const pending = {
      approvalId: 'exact-id',
      toolCallId: 'call-id',
      toolName: 'sensitiveProof',
      input: { values: [], exact: ' unchanged ' },
      preview: { title: 'Proof', description: 'Bounded preview' },
    };
    for (const invalid of [
      { ...pending, approvalId: ' ' },
      { ...pending, approvalId: 'a'.repeat(201) },
      { ...pending, toolCallId: '' },
      { ...pending, preview: { title: 'a'.repeat(201), description: '' } },
      { ...pending, preview: { title: 'Proof', description: 'a'.repeat(2001) } },
      { ...pending, input: 'a'.repeat(512000) },
    ]) {
      await expect(tasks.registerApproval('task', 0, [], invalid, 1)).rejects.toThrow();
    }
    await expect(tasks.registerApproval('task', 0, [], pending, 0)).rejects.toThrow();
    await expect(tasks.registerApproval('task', 0, [], pending, 1.5)).rejects.toThrow();
    expect(usage.eval).not.toHaveBeenCalled();
  });
});
