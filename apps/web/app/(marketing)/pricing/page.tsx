import { workspaceResumePath } from '@lib/workspace-landing';
import { Button } from '@notopia-uit/ui/components/shadcn/button';
import { docsHref } from '@notopia-uit/ui/lib/landing-links';
import Link from 'next/link';

import { PricingCatalog } from './pricing-catalog';

export const metadata = {
  title: 'Pricing',
  description: 'Compare workspace prices, collaboration limits, and AI allowance.',
};

export default function PricingPage() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-20">
      <header className="mb-10 max-w-2xl sm:mb-12">
        <p className="text-muted-foreground mb-3 text-sm font-medium">Workspace pricing</p>
        <h1 className="text-foreground text-4xl font-semibold tracking-tight sm:text-6xl">
          Find your workspace plan
        </h1>
        <p className="text-muted-foreground mt-4 max-w-lg text-base/relaxed sm:text-lg">
          Compare prices, collaboration limits, and AI allowance. Paid plans are billed per
          workspace.
        </p>
      </header>
      <PricingCatalog />
      <div className="border-border mt-10 flex flex-wrap items-center gap-x-5 gap-y-4 border-t pt-6">
        <Button asChild>
          <Link href={workspaceResumePath} prefetch={false}>
            Open a workspace
          </Link>
        </Button>
        <a
          href={`${docsHref}services/billing/`}
          className="text-muted-foreground hover:text-foreground text-sm underline underline-offset-4"
        >
          Billing documentation
        </a>
      </div>
    </div>
  );
}
