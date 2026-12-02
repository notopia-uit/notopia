import type { BillingPrice, BillingSubscription } from '@notopia-uit/api-gen';
import { describe, expect, it } from 'vitest';

import {
  formatAllowance,
  formatMoney,
  purchaseAction,
  isCheckoutConfirmed,
  annualSavings,
  planImprovements,
  parseCheckoutIntent,
} from './billing';

const price: BillingPrice = {
  id: 'price',
  plan: 'pro',
  interval: 'month',
  active: true,
  amount: 99000n,
  currency: 'vnd',
  lookupKey: 'pro_month',
  createdAt: new Date(),
};
const subscription: BillingSubscription = {
  id: 'sub',
  plan: 'plus',
  interval: 'month',
  status: 'active',
  cancelAtPeriodEnd: false,
  refunds: [],
};

describe('workspace billing actions', () => {
  it('calculates savings only for active, comparable monthly and yearly prices', () => {
    const yearly = { ...price, interval: 'year' as const, amount: 950400n };
    expect(annualSavings(price, yearly)).toEqual({ percent: 20, amount: 237600n });
    expect(annualSavings(price, { ...yearly, currency: 'usd' })).toBeNull();
    expect(annualSavings(price, { ...yearly, plan: 'plus' })).toBeNull();
    expect(annualSavings(price, { ...yearly, amount: 1200000n })).toBeNull();
    expect(annualSavings({ ...price, active: false }, yearly)).toBeNull();
    expect(annualSavings({ ...price, amount: 0n }, yearly)).toBeNull();
  });
  it('highlights real improvements without treating unlimited access as a downgrade', () => {
    const current = {
      limits: { ai_credits_monthly: 0n, members: -1n, revision_history_days: 7n },
      features: { auto_commit: false },
    };
    const next = {
      limits: { ai_credits_monthly: 200n, members: 5n, revision_history_days: -1n },
      features: { auto_commit: true },
    };
    expect(planImprovements(current, next)).toEqual([
      '200 AI credits / month',
      'Unlimited days of revision history',
      'Automatic commits',
    ]);
    expect(planImprovements(undefined, next)).toEqual([]);
    expect(planImprovements(next, next)).toEqual([]);
  });
  it('ignores corrupt checkout references and keeps the supported AI return context', () => {
    expect(
      parseCheckoutIntent({ plan: 'pro', interval: 'year', previousId: null, source: 'ai' })?.source
    ).toBe('ai');
    expect(parseCheckoutIntent({ plan: 'pro', interval: 'year' })).toBeNull();
    expect(parseCheckoutIntent({ plan: 'unknown', interval: 'year', previousId: null })).toBeNull();
    expect(parseCheckoutIntent(null)).toBeNull();
  });
  it('does not mistake an old active subscription or delayed entitlements for checkout confirmation', () => {
    const intent = { plan: 'pro', interval: 'lifetime', previousId: 'sub' };
    expect(isCheckoutConfirmed(intent, subscription, 'plus')).toBe(false);
    const upgraded = {
      ...subscription,
      id: 'new-sub',
      plan: 'pro' as const,
      interval: 'lifetime' as const,
    };
    expect(isCheckoutConfirmed(intent, upgraded, 'plus')).toBe(false);
    expect(isCheckoutConfirmed(null, upgraded, 'pro')).toBe(false);
    expect(isCheckoutConfirmed(intent, upgraded, 'pro')).toBe(true);
  });
  it('routes recurring subscriptions through the portal except lifetime upgrades', () => {
    expect(purchaseAction(null, price)).toBe('checkout');
    expect(purchaseAction(subscription, price)).toBe('portal');
    expect(purchaseAction(subscription, { ...price, interval: 'lifetime' })).toBe('checkout');
    expect(purchaseAction({ ...subscription, plan: 'pro' }, price)).toBe('current');
  });
  it('prevents duplicate lifetime purchases and archived-price checkout', () => {
    expect(purchaseAction({ ...subscription, interval: 'lifetime' }, price)).toBe('unavailable');
    expect(purchaseAction(null, { ...price, active: false })).toBe('unavailable');
  });
  it('formats VND without dividing by one hundred and preserves unlimited allowances', () => {
    expect(formatMoney(99000n, 'vnd')).toContain('99,000');
    expect(formatMoney(1999n, 'usd')).toContain('19.99');
    expect(formatAllowance(-1n, 'members')).toBe('Unlimited members');
    expect(formatAllowance(0n, 'AI credits / month')).toBe('0 AI credits / month');
  });
});
