'use client';

import { LockKeyhole } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';

import { planRestriction } from '../../lib/plan-access';
import { Alert, AlertDescription, AlertTitle } from '../shadcn/alert';
import { Button } from '../shadcn/button';

const UpgradeDialog = lazy(() =>
  import('./upgrade-dialog').then((module) => ({ default: module.UpgradeDialog }))
);

function ExplorePlans({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="col-start-2 mt-2 space-y-2">
      <p className="text-muted-foreground">
        Workspace owners can change the plan. Members can compare plans and ask an owner.
      </p>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Explore workspace plans
      </Button>
      {open && (
        <Suspense fallback={<p>Loading plans…</p>}>
          <UpgradeDialog workspaceId={workspaceId} open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </div>
  );
}

export function PlanAccessNotice({ error, workspaceId }: { error: unknown; workspaceId?: string }) {
  const restriction = planRestriction(error);
  if (!restriction) return null;
  return (
    <Alert aria-label="Workspace plan limit">
      <LockKeyhole aria-hidden="true" />
      <AlertTitle>{restriction.title}</AlertTitle>
      <AlertDescription>{restriction.message}</AlertDescription>
      {workspaceId && <ExplorePlans workspaceId={workspaceId} />}
    </Alert>
  );
}
