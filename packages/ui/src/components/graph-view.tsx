'use client';

import { getWorkspaceGraphOptions, NoteGraph } from '@notopia-uit/api-gen';
import { GraphSettingsDialog } from '@notopia-uit/ui/components/graph-settings-dialog';
import { Spinner } from '@notopia-uit/ui/components/shadcn/spinner';
import Graph, {
  type GraphData,
  type GraphLink,
  type GraphNode,
} from '@notopia-uit/ui/graph-view/graph';
import {
  defaultWorkspaceGraphSettings,
  type D3Config,
} from '@notopia-uit/ui/graph-view/graph-settings';
import { QueryErrorFallback } from '@notopia-uit/ui/hooks/query-error-fallback';
import { useQueryErrorHandler } from '@notopia-uit/ui/hooks/use-query-error-handler';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { planRestriction } from '../lib/plan-access';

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

  const {
    data: graphData = { nodes: [], links: [] },
    isError,
    error,
    isPending,
  } = useQuery({
    ...getWorkspaceGraphOptions({
      path: { workspaceId: workspaceId },
      query: { includeOrphans: showOrphansOnly },
    }),
    select: (dto: NoteGraph) => mapDtoNoteData(dto),
    retry: (count, error) => !planRestriction(error) && count < 3,
  });

  const handleSettingsChange = (settings: Partial<D3Config>) => {
    setGraphSettings(settings);
  };

  if (isPending) {
    return <Spinner />;
  }

  if (isError) {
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

  return (
    <div className="relative size-full">
      <Graph data={graphData} settings={graphSettings} />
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
