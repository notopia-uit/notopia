import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CheckoutReturn } from '../components/billing/checkout-return';
import type { WorkspaceBillingState } from '../hooks/use-workspace-billing';

const state = {
  workspace: { workspace: { id: 'workspace-1', name: 'My knowledge' } },
  entitlements: { plan: 'plus', limits: { ai_credits_monthly: 200n, members: 5n } },
  pending: false,
  refresh: () => Promise.resolve(),
} as WorkspaceBillingState;
const intent = { plan: 'plus', interval: 'month', previousId: null, source: 'ai' as const };

describe('checkout welcome screen', () => {
  it('does not celebrate or expose unlocked benefits while confirmation is pending', () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutReturn, {
        state,
        intent,
        confirmed: false,
        polling: false,
      })
    );
    expect(html).toContain('Your payment may still be processing');
    expect(html).toContain('Please don’t purchase again');
    expect(html).not.toContain('Upgrade activated');
    expect(html).not.toContain('200 AI credits');
    expect(html).not.toContain('Back to assistant');
  });

  it('shows confirmed allowances and the workspace-scoped AI return link', () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutReturn, {
        state,
        intent,
        confirmed: true,
        polling: false,
      })
    );
    expect(html).toContain('Upgrade activated');
    expect(html).toContain('200 AI credits / month');
    expect(html).toContain('href="/workspace/workspace-1/assistant"');
    expect(html).toContain('does not automatically rerun an AI request');
  });

  it('returns general purchases to the workspace rather than assuming AI context', () => {
    const html = renderToStaticMarkup(
      createElement(CheckoutReturn, {
        state,
        intent: { ...intent, source: 'billing' },
        confirmed: true,
        polling: false,
      })
    );
    expect(html).toContain('href="/workspace/workspace-1"');
    expect(html).not.toContain('Back to assistant');
  });
});
