import type { BillingPrice, BillingSubscription } from '@notopia-uit/api-gen';

export function formatMoney(amount: bigint | number, currency: string) {
  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency: currency.toUpperCase(),
    maximumFractionDigits: currency.toLowerCase() === 'vnd' ? 0 : 2,
  }).format(Number(amount) / (currency.toLowerCase() === 'vnd' ? 1 : 100));
}

export function purchaseAction(
  subscription: BillingSubscription | null | undefined,
  price: BillingPrice
) {
  if (!price.active) return 'unavailable';
  if (!subscription) return 'checkout';
  if (subscription.interval === 'lifetime') return 'unavailable';
  if (price.interval === 'lifetime') return 'checkout';
  if (subscription.plan === price.plan && subscription.interval === price.interval)
    return 'current';
  return 'portal';
}

export type CheckoutIntent = {
  plan: string;
  interval: string;
  previousId: string | null;
  source?: 'ai' | 'billing';
};

export function parseCheckoutIntent(value: unknown): CheckoutIntent | null {
  if (!value || typeof value !== 'object') return null;
  const intent = value as Partial<CheckoutIntent>;
  if (
    !['free', 'plus', 'pro'].includes(intent.plan ?? '') ||
    !['month', 'year', 'lifetime'].includes(intent.interval ?? '') ||
    !(intent.previousId === null || typeof intent.previousId === 'string')
  )
    return null;
  return {
    plan: intent.plan!,
    interval: intent.interval!,
    previousId: intent.previousId,
    source: intent.source === 'ai' ? 'ai' : 'billing',
  };
}

export function annualSavings(month: BillingPrice | undefined, year: BillingPrice | undefined) {
  if (
    !month?.active ||
    !year?.active ||
    month.interval !== 'month' ||
    year.interval !== 'year' ||
    month.plan !== year.plan ||
    month.currency.toLowerCase() !== year.currency.toLowerCase()
  )
    return null;
  const baseline = BigInt(month.amount) * 12n;
  const amount = baseline - BigInt(year.amount);
  if (baseline <= 0n || BigInt(year.amount) <= 0n || amount <= 0n) return null;
  const percent = Number((amount * 100n) / baseline);
  return percent > 0 ? { percent, amount } : null;
}

export const planAllowances = [
  ['ai_credits_monthly', 'AI credits / month'],
  ['members', 'members'],
  ['published_notes', 'published notes'],
  ['revision_history_days', 'days of revision history'],
  ['trash_retention_days', 'days of trash retention'],
  ['note_graph_max_depth', 'graph depth'],
] as const;

type PlanBenefits = {
  limits: Record<string, bigint | number>;
  features: Record<string, boolean>;
};

export function planImprovements(current: PlanBenefits | undefined, next: PlanBenefits) {
  if (!current) return [];
  const improvements: string[] = [];
  for (const [key, label] of planAllowances) {
    const before = current.limits[key];
    const after = next.limits[key];
    if (before === undefined || after === undefined || Number(before) === -1) continue;
    if (Number(after) === -1 || Number(after) > Number(before)) {
      improvements.push(formatAllowance(after, label)!);
    }
  }
  for (const [key, label] of [
    ['auto_commit', 'Automatic commits'],
    ['workspace_graph', 'Workspace graph'],
  ]) {
    if (next.features[key] && current.features[key] === false) improvements.push(label);
  }
  return improvements;
}

export function isCheckoutConfirmed(
  intent: CheckoutIntent | null,
  subscription: BillingSubscription | null | undefined,
  effectivePlan: string | undefined
) {
  return (
    !!intent &&
    !!subscription &&
    subscription.status === 'active' &&
    subscription.plan === intent.plan &&
    subscription.interval === intent.interval &&
    subscription.id !== intent.previousId &&
    effectivePlan === intent.plan
  );
}

export function formatBillingDate(value: Date | null | undefined) {
  return value ? new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' }) : null;
}

export function billingError(error: unknown) {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return 'Unable to update billing. Please try again.';
}

export function formatAllowance(value: bigint | number | undefined, suffix: string) {
  if (value === undefined) return null;
  return Number(value) === -1
    ? `Unlimited ${suffix}`
    : `${Number(value).toLocaleString()} ${suffix}`;
}
