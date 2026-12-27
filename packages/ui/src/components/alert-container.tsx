'use client';

import { AlertCircleIcon, CheckCircle2, X } from 'lucide-react';

import { useAlert } from '../hooks/use-alert';
import { Alert, AlertAction, AlertDescription, AlertTitle } from './shadcn/alert';
import { Button } from './shadcn/button';

export function AlertContainer() {
  const { alerts, removeAlert } = useAlert();

  return (
    <div className="pointer-events-none fixed inset-x-4 top-4 z-50 ml-auto flex max-w-sm flex-col gap-2">
      {alerts.map(({ id, type, title, message }) => {
        const isSuccess = type === 'success';
        const Icon = isSuccess ? CheckCircle2 : AlertCircleIcon;
        return (
          <Alert
            key={id}
            variant={isSuccess ? 'success' : 'destructive'}
            role={isSuccess ? 'status' : 'alert'}
            className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 pointer-events-auto shadow-sm motion-safe:duration-200"
          >
            <Icon aria-hidden="true" />
            <AlertTitle>{title}</AlertTitle>
            <AlertDescription>{message}</AlertDescription>
            <AlertAction>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Dismiss ${title}`}
                onClick={() => removeAlert(id)}
              >
                <X aria-hidden="true" />
              </Button>
            </AlertAction>
          </Alert>
        );
      })}
    </div>
  );
}
