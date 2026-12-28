'use client';

import { getWorkspaceGraphOptions, NoteGraph } from '@notopia-uit/api-gen';
import { GraphSettingsDialog } from '@notopia-uit/ui/components/graph-settings-dialog';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import Graph, {
  type GraphData,
  type GraphLink,
  type GraphNode,
} from '@notopia-uit/ui/graph-view/graph';
import { isTransientGraphError } from '@notopia-uit/ui/graph-view/graph-refresh-error';
import {
  defaultWorkspaceGraphSettings,
  type D3Config,
} from '@notopia-uit/ui/graph-view/graph-settings';
import { QueryErrorFallback } from '@notopia-uit/ui/hooks/query-error-fallback';
import { useQueryErrorHandler } from '@notopia-uit/ui/hooks/use-query-error-handler';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

export function mapDtoNoteData(dto: NoteGraph): GraphData {
  return {
    nodes: dto.nodes.map((node): GraphNode => ({
      id: node.id,
      name: node.name,
      type: node.type,
      ...(node.weight !== undefined ? { weight: node.weight } : {}),
    })),
    links: dto.links.map((link): GraphLink => ({
      source: link.source,
      target: link.target,
    })),
  };
}

export default function GraphView({ workspaceId }: { workspaceId: string }) {
  const { retry } = useQueryErrorHandler();
  const [showSettings, setShowSettings] = useState(true);
  const [graphSettings, setGraphSettings] = useState<Partial<D3Config>>(
    defaultWorkspaceGraphSettings
  );
  const [showOrphansOnly, setShowOrphansOnly] = useState(false);
  const lastGraph = useRef<{ workspaceId: string; data: GraphData } | undefined>(undefined);
  const blocked = useRef<{ workspaceId: string; dataUpdatedAt: number } | undefined>(undefined);

  const {
    data,
    isError,
    error,
    isPending,
    isSuccess,
    isFetching,
    isPlaceholderData,
    dataUpdatedAt,
  } = useQuery({
    ...getWorkspaceGraphOptions({
      path: { workspaceId: workspaceId },
      query: { includeOrphans: showOrphansOnly },
    }),
    placeholderData: (previous, query) =>
      query?.queryKey[0].path?.workspaceId === workspaceId ? previous : undefined,
    select: (dto: NoteGraph) => mapDtoNoteData(dto),
    retry: (count, error) => isTransientGraphError(error) && count < 3,
  });
  if (blocked.current?.workspaceId !== workspaceId) blocked.current = undefined;
  if (isError && !isTransientGraphError(error)) {
    blocked.current ??= { workspaceId, dataUpdatedAt };
    lastGraph.current = undefined;
  } else if (
    blocked.current &&
    isSuccess &&
    !isFetching &&
    !isPlaceholderData &&
    dataUpdatedAt > blocked.current.dataUpdatedAt
  ) {
    blocked.current = undefined;
  }
  if (data && !blocked.current) lastGraph.current = { workspaceId, data };
  const graphData = blocked.current
    ? undefined
    : (data ??
      (lastGraph.current?.workspaceId === workspaceId ? lastGraph.current.data : undefined));

  const handleSettingsChange = (settings: Partial<D3Config>) => {
    setGraphSettings(settings);
  };

  if ((isPending || (blocked.current && isFetching)) && !graphData) {
    return <Spinner />;
  }

  if (isError && !graphData) {
    return (
      <div className="flex h-100 items-center justify-center">
        <QueryErrorFallback
          error={error}
          workspaceId={workspaceId}
          onRetry={retry}
          title="Failed to Load Graph"
          description="Unable to load the workspace graph. Please try again."
        />
      </div>
    );
  }
  if (!graphData) return <Spinner />;

  return (
    <div className="relative size-full">
      <Graph data={graphData} settings={graphSettings} />
      {isError && (
        <div className="bg-background/95 absolute bottom-4 left-4 z-20 rounded-lg border p-4 shadow-lg">
          <QueryErrorFallback
            error={error}
            workspaceId={workspaceId}
            onRetry={retry}
            title="Failed to Update Graph"
            description="The previous graph is still shown. Please try again."
          />
        </div>
      )}
      <GraphSettingsDialog
        isOpen={showSettings}
        onOpenChange={setShowSettings}
        isLocalGraph={false}
        currentSettings={graphSettings}
        onSettingsChange={handleSettingsChange}
        showOrphans={showOrphansOnly}
        onOrphansOnlyChange={setShowOrphansOnly}
      />
    </div>
  );
}
