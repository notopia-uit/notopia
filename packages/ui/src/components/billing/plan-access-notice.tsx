'use client';

import { lazy, Suspense, useState } from 'react';

import { planRestriction } from '../../lib/plan-access';
import { Button } from '../shadcn/button';

const UpgradeDialog = lazy(() =>
  import('./upgrade-dialog').then((module) => ({ default: module.UpgradeDialog }))
);

function ExplorePlans({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="text-muted-foreground text-xs">
        Workspace owners can change the plan. Members can compare plans and ask an owner.
      </p>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Explore workspace plans
      </Button>
      {open && (
        <Suspense fallback={<p>Loading plans…</p>}>
          <UpgradeDialog workspaceId={workspaceId} open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </>
  );
}

export function PlanAccessNotice({ error, workspaceId }: { error: unknown; workspaceId?: string }) {
  const restriction = planRestriction(error);
  if (!restriction) return null;
  return (
    <section
      className="bg-muted/30 space-y-3 rounded-lg border p-4"
      aria-label="Workspace plan limit"
    >
      <h3 className="font-medium">{restriction.title}</h3>
      <p className="text-muted-foreground text-sm">{restriction.message}</p>
      {workspaceId && <ExplorePlans workspaceId={workspaceId} />}
    </section>
  );
}
