'use client';

import { lazy, Suspense, useState } from 'react';

import { AiRequestError } from '../../lib/ai-transport';
import { Button } from '../shadcn/button';

const UpgradeDialog = lazy(() =>
  import('./upgrade-dialog').then((module) => ({ default: module.UpgradeDialog }))
);

export function AiUpgradeAction({ error, workspaceId }: { error: unknown; workspaceId?: string }) {
  const [open, setOpen] = useState(false);
  if (!(error instanceof AiRequestError) || error.statusCode !== 402 || !workspaceId) return null;

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Explore workspace plans
      </Button>
      {open && (
        <Suspense fallback={<p className="text-muted-foreground self-center">Loading plans…</p>}>
          <UpgradeDialog workspaceId={workspaceId} open={open} onOpenChange={setOpen} source="ai" />
        </Suspense>
      )}
    </>
  );
}
