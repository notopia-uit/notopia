'use client';

import { getWorkspaceEvents, type GetWorkspaceEventsResponse } from '@notopia-uit/api-gen';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

import { fetchAccessTokenClientSide } from '../lib/get-access-token-client-side';
import {
  invalidateWorkspaceItemsOnEvent,
  invalidateWorkspaceMembershipOnEvent,
} from '../lib/workspace-events';

type WorkspaceEventPayload = GetWorkspaceEventsResponse;

interface WorkspaceEventsContextValue {
  subscribe: (handler: (event: WorkspaceEventPayload) => void) => () => void;
}

const WorkspaceEventsContext = createContext<WorkspaceEventsContextValue | null>(null);

export function WorkspaceEventsProvider({
  children,
  workspaceId,
}: {
  children: React.ReactNode;
  workspaceId: string;
}) {
  const queryClient = useQueryClient();
  const handlersRef = useRef<Set<(event: WorkspaceEventPayload) => void>>(new Set());

  const subscribe = useCallback((handler: (event: WorkspaceEventPayload) => void) => {
    handlersRef.current.add(handler);
    return () => {
      handlersRef.current.delete(handler);
    };
  }, []);

  useEffect(() => {
    const abortController = new AbortController();
    let reconnect: ReturnType<typeof setTimeout> | undefined;

    const connect = async () => {
      try {
        const { stream } = await getWorkspaceEvents({
          path: { workspaceId },
          signal: abortController.signal,
          security: [],
          fetch: async (input) => {
            const request = new Request(input);
            request.headers.set('Authorization', `Bearer ${await fetchAccessTokenClientSide()}`);
            return fetch(request);
          },
          onSseEvent: (raw) => {
            void invalidateWorkspaceMembershipOnEvent(queryClient, raw.data);
            void invalidateWorkspaceItemsOnEvent(queryClient, workspaceId, raw.data);
            handlersRef.current.forEach((handler) => handler(raw.data));
          },
          onSseError: (error) => {
            if (!abortController.signal.aborted) {
              console.error('Workspace events SSE error:', error);
            }
          },
        });

        for await (const _ of stream) {
          // consume stream to keep connection alive
        }
        if (!abortController.signal.aborted) {
          reconnect = setTimeout(() => void connect(), 3000);
        }
      } catch (error) {
        if (!abortController.signal.aborted) {
          console.error('Workspace events stream error:', error);
        }
      }
    };

    void connect();

    return () => {
      abortController.abort();
      clearTimeout(reconnect);
    };
  }, [workspaceId, queryClient]);

  return (
    <WorkspaceEventsContext.Provider value={{ subscribe }}>
      {children}
    </WorkspaceEventsContext.Provider>
  );
}

export function useWorkspaceEvents() {
  const context = useContext(WorkspaceEventsContext);
  if (!context) {
    throw new Error('useWorkspaceEvents must be used within a WorkspaceEventsProvider');
  }
  return context;
}
