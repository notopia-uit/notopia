import {
  getMyWorkspacesOptions,
  NoteWorkspaceRole,
  type GetMyWorkspacesResponse,
} from '@notopia-uit/api-gen';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { invalidateWorkspaceMembershipOnEvent } from './workspace-events';
import { canEditWorkspace } from './workspace-permissions';

async function until(check: () => boolean, message: string) {
  const deadline = Date.now() + 1000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

function workspaceMembership(role: NoteWorkspaceRole): GetMyWorkspacesResponse {
  return [
    {
      workspace: { id: 'workspace-1', name: 'Workspace', slug: 'workspace-1' },
      role,
    },
  ];
}

describe('live workspace editor permissions', () => {
  it('allows only owners and editors to edit', () => {
    expect(canEditWorkspace(NoteWorkspaceRole.OWNER)).toBe(true);
    expect(canEditWorkspace(NoteWorkspaceRole.EDITOR)).toBe(true);
    expect(canEditWorkspace(NoteWorkspaceRole.VIEWER)).toBe(false);
    expect(canEditWorkspace(undefined)).toBe(false);
  });

  it('refetches live editability on membership events in both directions', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let role: NoteWorkspaceRole = NoteWorkspaceRole.EDITOR;
    let fetches = 0;
    const observer = new QueryObserver(queryClient, {
      ...getMyWorkspacesOptions({}),
      queryFn: () => {
        fetches++;
        return Promise.resolve(workspaceMembership(role));
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await until(() => observer.getCurrentResult().data !== undefined, 'initial membership');
      expect(canEditWorkspace(observer.getCurrentResult().data?.[0]?.role)).toBe(true);

      fetches = 0;
      role = NoteWorkspaceRole.VIEWER;
      await invalidateWorkspaceMembershipOnEvent(queryClient, {
        id: 'event-1',
        event: 'WorkspaceMembersUpdatedEvent',
        data: { workspaceId: 'workspace-1' },
      });
      await until(
        () => observer.getCurrentResult().data?.[0]?.role === NoteWorkspaceRole.VIEWER,
        'viewer membership refetch'
      );
      expect(fetches).toBeGreaterThan(0);
      expect(canEditWorkspace(observer.getCurrentResult().data?.[0]?.role)).toBe(false);

      fetches = 0;
      role = NoteWorkspaceRole.EDITOR;
      await invalidateWorkspaceMembershipOnEvent(queryClient, {
        id: 'event-2',
        event: 'WorkspaceMembersUpdatedEvent',
        data: { workspaceId: 'workspace-1' },
      });
      await until(
        () => observer.getCurrentResult().data?.[0]?.role === NoteWorkspaceRole.EDITOR,
        'editor membership refetch'
      );
      expect(fetches).toBeGreaterThan(0);
      expect(canEditWorkspace(observer.getCurrentResult().data?.[0]?.role)).toBe(true);
    } finally {
      unsubscribe();
      queryClient.clear();
    }
  });

  it('does not refetch membership for unrelated workspace events', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let fetches = 0;
    const observer = new QueryObserver(queryClient, {
      ...getMyWorkspacesOptions({}),
      queryFn: () => {
        fetches++;
        return Promise.resolve(workspaceMembership(NoteWorkspaceRole.EDITOR));
      },
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      await until(() => observer.getCurrentResult().data !== undefined, 'initial membership');
      const initialFetches = fetches;

      await invalidateWorkspaceMembershipOnEvent(queryClient, {
        id: 'event-3',
        event: 'WorkspaceItemsUpdatedEvent',
        data: { workspaceId: 'workspace-1' },
      });

      expect(fetches).toBe(initialFetches);
      expect(observer.getCurrentResult().data?.[0]?.role).toBe(NoteWorkspaceRole.EDITOR);
      expect(
        queryClient.getQueryState(getMyWorkspacesOptions({}).queryKey)?.isInvalidated
      ).not.toBe(true);
    } finally {
      unsubscribe();
      queryClient.clear();
    }
  });
});
