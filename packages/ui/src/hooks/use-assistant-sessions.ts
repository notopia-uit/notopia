'use client';

import {
  createAiSessionMutation,
  deleteAiSessionMutation,
  getAiSessionOptions,
  listAiSessionMessagesInfiniteOptions,
  listAiSessionsInfiniteOptions,
  renameAiSessionMutation,
} from '@notopia-uit/api-gen';
import { createClient } from '@notopia-uit/api-gen/client';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchAi } from '../lib/ai-transport';
import { assistantAccessLost, type AssistantCapabilities } from '../lib/assistant-history';
import { fetchAccessTokenClientSide } from '../lib/get-access-token-client-side';

export function useAssistantSessions({
  api,
  workspaceId,
  userId,
  sessionId,
  capabilities,
  localActive,
  accessDenied = false,
}: {
  api: string;
  workspaceId: string;
  userId: string;
  sessionId?: string;
  capabilities: AssistantCapabilities;
  localActive: boolean;
  accessDenied?: boolean;
}) {
  const queryClient = useQueryClient();
  const [revoked, setRevoked] = useState(false);
  const baseUrl = api.replace(/\/$/, '').replace(/\/ai$/, '');
  const client = useMemo(
    () =>
      createClient({
        baseUrl,
        auth: fetchAccessTokenClientSide,
        fetch: async (request, init) => {
          try {
            return await fetchAi(request, init);
          } catch (error) {
            const missingSession =
              error instanceof Error &&
              'statusCode' in error &&
              error.statusCode === 404 &&
              !new URL(
                request instanceof Request ? request.url : String(request)
              ).pathname.endsWith('/sessions');
            if (assistantAccessLost(error) && !missingSession) setRevoked(true);
            throw error;
          }
        },
      }),
    [baseUrl]
  );
  const enabled = capabilities.canRead && !revoked && !accessDenied;
  const scope = { client, path: { workspaceId } };
  const detailScope = { client, path: { workspaceId, sessionId: sessionId ?? '' } };
  const listOptions = listAiSessionsInfiniteOptions(scope);
  const detailOptions = getAiSessionOptions(detailScope);
  const historyOptions = listAiSessionMessagesInfiniteOptions(detailScope);
  const listKey = { ...listOptions.queryKey[0], viewerId: userId };
  const detailKey = { ...detailOptions.queryKey[0], viewerId: userId };
  const historyKey = { ...historyOptions.queryKey[0], viewerId: userId };
  const filter = useMemo(
    () => ({
      predicate: (query: { queryKey: readonly unknown[] }) => {
        const key = query.queryKey[0] as
          | {
              viewerId?: string;
              baseUrl?: string;
              path?: { workspaceId?: string };
            }
          | undefined;
        return (
          key?.viewerId === userId &&
          key.baseUrl === baseUrl &&
          key.path?.workspaceId === workspaceId
        );
      },
    }),
    [userId, baseUrl, workspaceId]
  );
  useEffect(() => {
    if (!enabled) {
      void queryClient.cancelQueries(filter).then(() => queryClient.removeQueries(filter));
    } else if (localActive) {
      void queryClient.cancelQueries(filter);
    }
  }, [enabled, localActive, queryClient, filter]);

  const list = useInfiniteQuery({
    ...listOptions,
    queryKey: [listKey],
    initialPageParam: { path: { workspaceId } },
    getNextPageParam: (page) => page.nextCursor,
    enabled,
    retry: false,
    refetchInterval: localActive ? false : 5000,
    refetchOnWindowFocus: !localActive,
  });
  const detail = useQuery({
    ...detailOptions,
    queryKey: [detailKey],
    enabled: enabled && !!sessionId,
    retry: false,
    refetchInterval: localActive ? false : 3000,
    refetchOnWindowFocus: !localActive,
  });
  const history = useInfiniteQuery({
    ...historyOptions,
    queryKey: [historyKey],
    initialPageParam: { path: detailScope.path },
    getNextPageParam: (page) => page.nextCursor,
    enabled: enabled && !!sessionId,
    retry: false,
    refetchInterval: localActive ? false : 3000,
    refetchOnWindowFocus: !localActive,
  });
  const refresh = useCallback(() => queryClient.invalidateQueries(filter), [queryClient, filter]);
  const create = useMutation({ ...createAiSessionMutation({ client }), onSuccess: refresh });
  const rename = useMutation({ ...renameAiSessionMutation({ client }), onSuccess: refresh });
  const remove = useMutation({ ...deleteAiSessionMutation({ client }), onSuccess: refresh });
  return { list, detail, history, create, rename, remove, refresh, enabled };
}
