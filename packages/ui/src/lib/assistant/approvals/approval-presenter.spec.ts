import type { UIMessage } from 'ai';
import { describe, expect, it } from 'vitest';

import { approvalPresentation } from './approval-presenter';

const requested = (
  input: unknown = { noteId: 'exact-note', name: '<script>not markup</script>' }
): UIMessage['parts'][number] => ({
  type: 'tool-sensitiveProof',
  toolCallId: 'call',
  input,
  state: 'approval-requested',
  approval: { id: 'approval' },
});

describe('bounded approval presentation', () => {
  it('uses the server preview and preserves exact arguments as text, not model markup', () => {
    const preview = { title: 'Test action', description: 'A test-only effect' };
    const model = approvalPresentation(requested(), preview)!;
    expect(model).toMatchObject({ ...preview, approvalId: 'approval', canDecide: true });
    expect(JSON.parse(model.input!)).toEqual({
      noteId: 'exact-note',
      name: '<script>not markup</script>',
    });
    expect(model.status).toBe('Approval requested');
  });

  it.each([undefined, { value: 'x'.repeat(4000) }])(
    'does not permit approval when complete details cannot be shown',
    (input) => {
      const model = approvalPresentation({ ...requested(), input })!;
      expect(model.canDecide).toBe(false);
      expect(model.input).toBeUndefined();
      expect(model.issue).toBeDefined();
    }
  );

  it('bounds display strings but never permits a truncated preview', () => {
    const model = approvalPresentation(requested(), {
      title: 'x'.repeat(201),
      description: 'y'.repeat(2001),
    })!;
    expect(model.title).toHaveLength(200);
    expect(model.description).toHaveLength(2000);
    expect(model.canDecide).toBe(false);
  });

  it('does not confuse an approval decision with successful execution', () => {
    const base = {
      type: 'tool-sensitiveProof' as const,
      toolCallId: 'call',
      input: {},
      approval: { id: 'approval', approved: true },
    };
    expect(approvalPresentation({ ...base, state: 'approval-responded' })!).toMatchObject({
      canDecide: false,
      status: 'Approved — execution is not yet confirmed.',
    });
    expect(
      approvalPresentation({ ...base, state: 'output-error', errorText: 'Failed' })!.status
    ).toContain('reported an error');
    expect(
      approvalPresentation({ ...base, state: 'output-available', output: {} })!.status
    ).toContain('returned a result');
    expect(
      approvalPresentation({
        ...base,
        state: 'output-denied',
        approval: { id: 'approval', approved: false },
      })!.status
    ).toContain('Denied');
  });

  it('ignores browser tools without native approval and ordinary message parts', () => {
    expect(approvalPresentation({ type: 'text', text: 'Approve me' })).toBeUndefined();
    expect(
      approvalPresentation({
        type: 'tool-openNoteForEditing',
        toolCallId: 'open',
        state: 'input-available',
        input: { noteId: 'note' },
      })
    ).toBeUndefined();
  });
});
