'use client';

import { FileArchive } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { toAppError } from '../lib/errors';
import { Button } from './shadcn/button';
import { Spinner } from './shadcn/spinner';

interface WorkspaceExportSectionProps {
  workspaceId: string;
  workspaceName: string;
}

export function WorkspaceExportSection({
  workspaceId,
  workspaceName,
}: WorkspaceExportSectionProps) {
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<string>();
  const [error, setError] = useState<string>();
  const controllerRef = useRef<AbortController | null>(null);
  const isMounted = useRef(true);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  const startExport = async () => {
    if (controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setError(undefined);
    setProgress('Preparing export…');
    setIsExporting(true);
    try {
      const { exportWorkspace } = await import('../lib/export/workspace-export');
      await exportWorkspace({
        workspaceId,
        workspaceName,
        signal: controller.signal,
        onProgress: (message) => {
          if (isMounted.current && controllerRef.current === controller) setProgress(message);
        },
      });
    } catch (err) {
      if (!controller.signal.aborted && isMounted.current && controllerRef.current === controller) {
        setError(toAppError(err, 'Could not export this workspace.').message);
      }
    } finally {
      const ownsSlot = controllerRef.current === controller;
      if (ownsSlot) controllerRef.current = null;
      if (ownsSlot && isMounted.current) {
        setIsExporting(false);
        setProgress(undefined);
      }
    }
  };

  const cancelExport = () => {
    const controller = controllerRef.current;
    if (!controller) return;
    controllerRef.current = null;
    controller.abort();
    setIsExporting(false);
    setProgress(undefined);
  };

  return (
    <div className="space-y-3">
      <h3 className="text-sm font-medium">Export workspace</h3>
      <p className="text-muted-foreground text-sm">
        Download every note in this workspace as a .zip archive of Markdown files, keeping the
        folder structure. The export uses the latest committed version of each note; uncommitted
        changes and notes in the Recycle Bin are not included.
      </p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" onClick={startExport} disabled={isExporting}>
          {isExporting ? <Spinner aria-hidden="true" /> : <FileArchive aria-hidden="true" />}
          Export workspace (.zip)
        </Button>
        {isExporting && (
          <Button type="button" variant="ghost" onClick={cancelExport}>
            Cancel
          </Button>
        )}
      </div>
      {isExporting && progress && (
        <p role="status" className="text-muted-foreground text-sm">
          {progress}
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
