'use client';

import { Button } from '@notopia-uit/ui/components/shadcn/button';
import { useEffect } from 'react';

export default function AssistantError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error('Assistant route failed:', error);
  }, [error]);
  return (
    <div role="alert" className="space-y-4 p-8">
      <h1 className="text-xl font-semibold">Could not load the assistant</h1>
      <p>Try again, or return to another workspace.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
