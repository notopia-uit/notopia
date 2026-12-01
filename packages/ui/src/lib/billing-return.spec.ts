import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { CheckoutReturn } from '../components/billing/checkout-return';
import { PlanComparison } from '../components/billing/plan-comparison';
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

describe('disabled plan actions', () => {
  const comparison = {
    ...state,
    isOwner: true,
    plans: [
      {
        tier: 'pro',
        features: {},
        limits: {},
        prices: [
          {
            id: 'lifetime-offer',
            plan: 'pro',
            interval: 'lifetime',
            active: true,
            amount: 2490000n,
            currency: 'vnd',
            lookupKey: 'pro_lifetime',
            createdAt: new Date(),
          },
        ],
      },
    ],
  } as WorkspaceBillingState;

  it('explains owner-only actions for both recurring and lifetime offers', () => {
    const html = renderToStaticMarkup(
      createElement(PlanComparison, {
        state: { ...comparison, isOwner: false },
      })
    );
    expect(html).toContain('Only workspace owners can change the plan');
    expect(html).toContain('Only workspace owners can purchase lifetime access');
    expect(html).toContain('aria-describedby=');
  });

  it('explains existing lifetime access rather than suggesting another purchase', () => {
    const html = renderToStaticMarkup(
      createElement(PlanComparison, {
        state: {
          ...comparison,
          billing: { subscription: { interval: 'lifetime' } } as WorkspaceBillingState['billing'],
        },
      })
    );
    expect(html).toContain('Another subscription is not needed');
    expect(html).toContain('Lifetime access is already active');
  });

  it('explains missing prices and actions already in progress', () => {
    const html = renderToStaticMarkup(createElement(PlanComparison, { state: comparison }));
    expect(html).toContain('This billing option is not currently available');
    const pending = renderToStaticMarkup(
      createElement(PlanComparison, {
        state: { ...comparison, pending: true },
      })
    );
    expect(pending).toContain('A billing action is in progress');
  });
});
