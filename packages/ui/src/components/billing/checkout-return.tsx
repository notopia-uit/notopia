'use client';

import { Check, CheckCircle2, RefreshCw, Sparkles } from 'lucide-react';
import Link from 'next/link';

import type { WorkspaceBillingState } from '../../hooks/use-workspace-billing';
import { formatAllowance, planAllowances, type CheckoutIntent } from '../../lib/billing';
import { Badge } from '../shadcn/badge';
import { Button } from '../shadcn/button';

export function CheckoutReturn({
  state,
  intent,
  confirmed,
  polling,
}: {
  state: WorkspaceBillingState;
  intent: CheckoutIntent | null;
  confirmed: boolean;
  polling: boolean;
}) {
  const workspaceId = state.workspace!.workspace.id;
  const benefits = planAllowances.slice(0, 4).flatMap(([key, label]) => {
    const value = formatAllowance(state.entitlements?.limits[key], label);
    return value ? [value] : [];
  });

  return (
    <section
      className={`rounded-xl border p-6 sm:p-8 ${confirmed ? 'border-primary/40 bg-primary/5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500' : 'bg-muted/40'}`}
      aria-label="Checkout confirmation"
      aria-live="polite"
    >
      <div className="flex items-start gap-4">
        <div className="bg-background text-primary rounded-full border p-3">
          {confirmed ? (
            <CheckCircle2 className="size-7" aria-hidden="true" />
          ) : (
            <RefreshCw
              className={`size-7 ${polling ? 'motion-safe:animate-spin' : ''}`}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <Badge variant="secondary">
            {confirmed ? 'Upgrade activated' : 'Awaiting confirmation'}
          </Badge>
          <h2 className="text-2xl font-semibold tracking-tight">
            {confirmed ? (
              <>
                Your workspace is now on{' '}
                <span className="capitalize">{state.entitlements?.plan}</span>!
              </>
            ) : polling ? (
              'Getting your workspace ready…'
            ) : (
              'Your payment may still be processing'
            )}
          </h2>
          <p className="text-muted-foreground text-sm">
            {confirmed
              ? `Your subscription and workspace access are confirmed. These benefits are now included for ${state.workspace?.workspace.name}.`
              : 'We’re checking with the billing service before unlocking your welcome screen. Please don’t purchase again while confirmation is pending.'}
          </p>
          {confirmed && (
            <ul className="grid gap-3 py-3 text-sm sm:grid-cols-2">
              {benefits.map((benefit) => (
                <li key={benefit} className="flex items-center gap-2">
                  <Check className="text-primary size-4 shrink-0" aria-hidden="true" />
                  {benefit}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-3 pt-1">
            {confirmed && (
              <Button asChild>
                <Link
                  href={
                    intent?.source === 'ai'
                      ? `/workspace/${workspaceId}/assistant`
                      : `/workspace/${workspaceId}`
                  }
                >
                  <Sparkles className="size-4" aria-hidden="true" />
                  {intent?.source === 'ai' ? 'Back to assistant' : 'Explore your workspace'}
                </Link>
              </Button>
            )}
            <Button variant="outline" disabled={state.pending} onClick={() => void state.refresh()}>
              Refresh billing
            </Button>
          </div>
          {confirmed && intent?.source === 'ai' && (
            <p className="text-muted-foreground text-xs">
              Return to the assistant to send your prompt again. An upgrade does not automatically
              rerun an AI request.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
