'use client';

import { type BillingPlan, useListPlansQuery } from '@notopia-uit/api-gen';
import { Button } from '@notopia-uit/ui/components/shadcn/button';
import { Card, CardContent, CardHeader } from '@notopia-uit/ui/components/shadcn/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@notopia-uit/ui/components/shadcn/table';
import { formatMoney } from '@notopia-uit/ui/lib/billing';
import { cn } from '@notopia-uit/ui/lib/shadcn/utils';

const tiers = ['free', 'plus', 'pro'] as const;
const tierColors = {
  free: 'bg-slate-500 dark:bg-slate-400',
  plus: 'bg-sky-600 dark:bg-sky-400',
  pro: 'bg-amber-600 dark:bg-amber-400',
};

const priceLabels = { month: 'Monthly', year: 'Yearly', lifetime: 'One-time' };
const intervals = ['month', 'year', 'lifetime'] as const;
const limits = [
  ['members', 'Workspace members'],
  ['published_notes', 'Published notes'],
  ['note_graph_max_depth', 'Note graph depth'],
  ['ai_credits_monthly', 'Monthly AI credits'],
  ['revision_history_days', 'Revision history (days)'],
  ['trash_retention_days', 'Trash retention (days)'],
] as const;
const features = [
  ['workspace_graph', 'Workspace graph'],
  ['auto_commit', 'Automatic commits'],
] as const;

const numberFormat = new Intl.NumberFormat('en');

function PlanPriceCard({ plan }: { plan: BillingPlan }) {
  const prices = intervals.flatMap((interval) =>
    plan.prices.filter((price) => price.active && price.interval === interval)
  );

  return (
    <Card className="relative min-w-0 overflow-hidden">
      <div
        aria-hidden="true"
        className={cn('absolute inset-x-0 top-0 h-1', tierColors[plan.tier])}
      />
      <CardHeader>
        <h2 className="text-xl font-semibold capitalize">{plan.tier}</h2>
      </CardHeader>
      <CardContent>
        {plan.tier === 'free' ? (
          <p className="text-lg font-semibold">No charge</p>
        ) : prices.length ? (
          <dl className="divide-border divide-y">
            {prices.map((price) => (
              <div
                key={price.id}
                className="flex flex-wrap items-baseline justify-between gap-x-3 py-2.5 first:pt-0 last:pb-0"
              >
                <dt className="text-muted-foreground text-sm">{priceLabels[price.interval]}</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {formatMoney(price.amount, price.currency)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-muted-foreground text-sm">No price is currently available.</p>
        )}
      </CardContent>
    </Card>
  );
}

function PlanLimitsTable({ plans }: { plans: BillingPlan[] }) {
  return (
    <section className="mt-12" aria-labelledby="plan-comparison">
      <h2 id="plan-comparison" className="text-2xl font-semibold tracking-tight sm:text-3xl">
        Compare plan limits
      </h2>
      <p className="text-muted-foreground mt-2 mb-5 text-sm">
        Bars compare finite limits within each row.
      </p>
      <div className="border-border bg-card overflow-hidden rounded-xl border">
        <Table className="table-fixed" aria-labelledby="plan-comparison">
          <TableHeader className="bg-muted/60">
            <TableRow>
              <TableHead scope="col" className="w-1/3 px-1.5 text-xs sm:px-5 sm:text-sm">
                Per workspace
              </TableHead>
              {plans.map(({ tier }) => (
                <TableHead key={tier} scope="col" className="px-1.5 py-3 sm:px-5">
                  <span className="inline-flex items-center gap-1.5 capitalize">
                    <span
                      aria-hidden="true"
                      className={cn('size-2 rounded-full', tierColors[tier])}
                    />
                    {tier}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {limits.map(([key, label]) => {
              const max = Math.max(0, ...plans.map((plan) => Number(plan.limits[key] ?? 0)));

              return (
                <TableRow key={key}>
                  <th scope="row" className="px-1.5 py-3 text-left font-medium sm:px-5 sm:py-4">
                    {label}
                  </th>
                  {plans.map(({ tier, limits: planLimits }) => {
                    const value = planLimits[key];
                    return (
                      <TableCell
                        key={tier}
                        className="px-1.5 py-3 text-xs font-medium wrap-anywhere whitespace-normal tabular-nums sm:px-5 sm:py-4 sm:text-sm"
                      >
                        {value === undefined ? (
                          <span className="text-muted-foreground">Not listed</span>
                        ) : Number(value) === -1 ? (
                          <span className="text-muted-foreground">Unlimited</span>
                        ) : (
                          <>
                            {numberFormat.format(value)}
                            <div
                              aria-hidden="true"
                              className="bg-muted mt-1.5 h-1.5 overflow-hidden rounded-full"
                            >
                              <div
                                className={cn('h-full rounded-full', tierColors[tier])}
                                style={{ width: `${max ? (Number(value) / max) * 100 : 0}%` }}
                              />
                            </div>
                          </>
                        )}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
            {features.map(([key, label]) => (
              <TableRow key={key}>
                <th scope="row" className="px-1.5 py-3 text-left font-medium sm:px-5 sm:py-4">
                  {label}
                </th>
                {plans.map(({ tier, features: planFeatures }) => (
                  <TableCell
                    key={tier}
                    className="px-1.5 text-xs whitespace-normal sm:px-5 sm:text-sm"
                  >
                    {planFeatures[key] === undefined
                      ? 'Not listed'
                      : planFeatures[key]
                        ? 'Yes'
                        : 'No'}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground mt-4 max-w-2xl text-sm/relaxed">
        Each AI credit covers one started generation, including its tool steps. Credits reset at the
        start of each UTC calendar month.
      </p>
    </section>
  );
}

export function PricingCatalog() {
  const catalog = useListPlansQuery();
  const plans = tiers.flatMap((tier) => catalog.data?.filter((plan) => plan.tier === tier) ?? []);

  if (!plans.length) {
    return (
      <div className="border-border bg-card space-y-4 rounded-xl border p-6">
        <output className="text-muted-foreground block">
          {catalog.isFetching ? 'Loading plans…' : 'Pricing is currently unavailable.'}
        </output>
        {!catalog.isFetching && (
          <Button variant="outline" onClick={() => void catalog.refetch()}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        {plans.map((plan) => (
          <PlanPriceCard key={plan.tier} plan={plan} />
        ))}
      </div>
      <PlanLimitsTable plans={plans} />
    </>
  );
}
