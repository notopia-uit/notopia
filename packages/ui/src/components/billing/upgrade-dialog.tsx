'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '../shadcn/dialog';
import { BillingSettings } from './billing-settings';

export function UpgradeDialog({
  workspaceId,
  open,
  onOpenChange,
  source = 'billing',
}: {
  workspaceId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source?: 'ai' | 'billing';
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            {source === 'ai' ? 'Keep working with AI' : 'Upgrade your workspace'}
          </DialogTitle>
          <DialogDescription>
            {source === 'ai'
              ? 'Your workspace has no AI credits available. Compare monthly allowances and find more room for your ideas.'
              : 'See what your workspace gains, choose your billing interval, and pay securely with Stripe.'}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <BillingSettings
            key={workspaceId}
            workspaceId={workspaceId}
            comparisonOnly
            source={source}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
