'use client';
import { getMyWorkspacesOptions, useRenameWorkspaceMutation } from '@notopia-uit/api-gen';
import { Button } from '@notopia-uit/ui/components/shadcn/button';
import { Input } from '@notopia-uit/ui/components/shadcn/input';
import { Label } from '@notopia-uit/ui/components/shadcn/label';
import { Separator } from '@notopia-uit/ui/components/shadcn/separator';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import { QueryErrorFallback } from '@notopia-uit/ui/hooks/query-error-fallback';
import { useAlert } from '@notopia-uit/ui/hooks/use-alert';
import { useQueryErrorHandler } from '@notopia-uit/ui/hooks/use-query-error-handler';
import { useQuery } from '@tanstack/react-query';
import { useState, useEffect } from 'react';

import { AppearanceSettings } from './appearance-settings';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './shadcn/alert-dialog';
import { TemplateFolderSettings } from './template-folder-settings';
import { WorkspaceExportSection } from './workspace-export-section';

interface GeneralSettingsProps {
  workspaceId: string;
}

export function GeneralSettings({ workspaceId }: GeneralSettingsProps) {
  const {
    data: allWorkspaceData,
    isPending,
    isError,
    error,
  } = useQuery({
    ...getMyWorkspacesOptions({}),
  });
  const { retry } = useQueryErrorHandler();
  const [workspaceName, setWorkspaceName] = useState('');
  useEffect(() => {
    if (allWorkspaceData) {
      const currentWorkspace = allWorkspaceData.find((ws) => ws.workspace.id === workspaceId);
      if (currentWorkspace) {
        setWorkspaceName(currentWorkspace.workspace.name);
      }
    }
  }, [allWorkspaceData, workspaceId]);

  const { showAlert } = useAlert();

  const { mutate: renameWorkspace, isPending: isRenaming } = useRenameWorkspaceMutation({
    onSuccess: (_, variables) => {
      showAlert({
        type: 'success',
        title: 'Workspace Renamed',
        message: `Workspace successfully renamed to "${variables.body.name}".`,
      });
    },
    onError: (error) => {
      showAlert({
        type: 'error',
        title: 'Rename Failed',
        message: `Failed to rename workspace. ${error instanceof Error ? error.message : 'Please try again.'}`,
      });
    },
  });
  if (isPending) {
    return <Spinner />;
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <QueryErrorFallback
          error={error}
          onRetry={retry}
          title="Failed to Load Workspace Settings"
          description="Unable to fetch workspace information. Please try again."
        />
      </div>
    );
  }

  const currentWorkspace = allWorkspaceData.find((ws) => ws.workspace.id === workspaceId);
  const role = currentWorkspace?.role;

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="workspace-name">Workspace Name</Label>
          <Input
            id="workspace-name"
            defaultValue={workspaceName}
            onChange={(e) => setWorkspaceName(e.target.value)}
          />
          <p className="text-muted-foreground text-sm">
            This is the name that will be displayed on your workspace dashboard and invitations.
          </p>
        </div>
      </div>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button disabled={isRenaming || !workspaceName.trim()}>
            {isRenaming ? 'Updating...' : 'Update workspace'}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename Workspace</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to rename this workspace to "{workspaceName}"? This change will
              be visible to all members inside the workspace.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                renameWorkspace({
                  path: { workspaceId: workspaceId },
                  body: { name: workspaceName },
                })
              }
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Separator />
      <AppearanceSettings />

      <Separator />
      <WorkspaceExportSection
        key={workspaceId}
        workspaceId={workspaceId}
        workspaceName={currentWorkspace?.workspace.name ?? ''}
      />

      {(role === 'owner' || role === 'editor') && (
        <>
          <Separator />
          <TemplateFolderSettings key={workspaceId} workspaceId={workspaceId} />
        </>
      )}
    </div>
  );
}
