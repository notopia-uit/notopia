import type { UIMessage } from 'ai';
import type { ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';

import { AssistantApproval } from '../../src/components/assistant-approval';

export async function verifyApprovalCard() {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  let renders = 0;
  let decisions = 0;
  const part: UIMessage['parts'][number] = {
    type: 'tool-sensitiveProof',
    toolCallId: 'call',
    state: 'approval-requested',
    input: { target: 'exact-note', effect: '<img src=x onerror="throw 1">' },
    approval: { id: 'approval' },
  };
  const base: ComponentProps<typeof AssistantApproval> = {
    part,
    live: {
      approvalId: 'approval',
      messageId: 'message',
      expiresAt: Date.now() + 60000,
      preview: {
        title: '<strong>Exact action</strong>',
        description: 'Test-only target and effect',
      },
    },
    phase: 'awaiting-approval',
    initiatedBy: 'member author',
    onDecision: () => {
      decisions++;
    },
  };
  async function until(predicate: () => boolean) {
    const deadline = Date.now() + 6000;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error(`Approval card timed out: ${host.textContent}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
  async function render(props: ComponentProps<typeof AssistantApproval>) {
    const revision = String(++renders);
    root.render(
      <div data-revision={revision}>
        <AssistantApproval key={revision} {...props} />
      </div>
    );
    await until(() => host.firstElementChild?.getAttribute('data-revision') === revision);
  }
  const disabled = () => {
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('button')];
    if (buttons.length !== 2 || buttons.some((button) => !button.disabled))
      throw new Error('An inactive approval received usable decision controls');
    buttons.forEach((button) => button.click());
  };
  try {
    await render(base);
    if (
      host.querySelector('img, strong') ||
      !host.textContent?.includes('<strong>Exact action</strong>')
    )
      throw new Error('An approval preview was interpreted as markup');
    if (
      !host.querySelector('pre')?.textContent?.includes('exact-note') ||
      !host.textContent?.includes('member author')
    )
      throw new Error('Exact arguments or run attribution are missing');
    const summary = host.querySelector('summary')!;
    summary.focus();
    if (document.activeElement !== summary)
      throw new Error('Action details are not keyboard accessible');
    summary.click();
    if (!host.querySelector('details')?.open) throw new Error('Action details cannot be expanded');
    if (
      [...host.querySelectorAll('button')].some((button) =>
        ['Accept', 'Discard', 'Commit'].includes(button.textContent!.trim())
      )
    )
      throw new Error('Backend approval is coupled to editor review');

    await render({ ...base, phase: 'deciding' });
    disabled();
    if (!host.textContent?.includes('Submitting decision'))
      throw new Error('Missing pending feedback');
    await render({ ...base, live: { ...base.live!, expiresAt: Date.now() - 1 } });
    disabled();
    if (!host.textContent?.includes('expired')) throw new Error('Missing expiry feedback');
    await render({ ...base, live: undefined });
    if (host.querySelector('button') || !host.textContent?.includes('saved or inactive'))
      throw new Error('Saved or stopped approval received live controls');
    await render({ ...base, live: { ...base.live!, approvalId: 'different' } });
    if (host.querySelector('button'))
      throw new Error('A foreign preview activated a saved approval');

    await render({ ...base, part: { ...part, input: { effect: 'x'.repeat(4000) } } });
    disabled();
    if (!host.querySelector('[role="alert"]')) throw new Error('Missing oversized-preview warning');
    await render({
      ...base,
      onDecision: () => Promise.reject(new Error('Decision failed safely')),
    });
    host.querySelector<HTMLButtonElement>('button[aria-label="Approve backend action"]')!.click();
    await until(() => !!host.querySelector('[role="alert"]'));
    disabled();
    if (!host.textContent?.includes('Decision failed safely'))
      throw new Error('Decision error is not visible');

    await render({ ...base, live: { ...base.live!, expiresAt: Date.now() + 40 } });
    await new Promise((resolve) => setTimeout(resolve, 60));
    host.querySelector<HTMLButtonElement>('button[aria-label="Approve backend action"]')!.click();
    if (decisions) throw new Error('A late click was accepted between countdown updates');
    await until(() => !!host.textContent?.includes('expired'));
    disabled();
  } finally {
    root.unmount();
    host.remove();
  }
}
