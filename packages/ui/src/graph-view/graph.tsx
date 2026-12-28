'use client';

import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';

import { Button } from '../components/shadcn/button';
import { renderGraph } from './graph-render';
import type { D3Config } from './graph-settings';

import styles from './graph.module.css';

export type { D3Config } from './graph-settings';

interface GraphProps {
  data: GraphData;
  currentSlug?: string;
  settings?: Partial<D3Config>;
  className?: string;
  onNodeClick?: (nodeId: string, nodeType: 'note' | 'tag') => void;
}

export interface GraphNode {
  id: string;
  name: string;
  type: 'note' | 'tag';
  weight?: number;
}

export interface GraphLink {
  source: string;
  target: string;
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export default function Graph({
  data,
  currentSlug = '',
  settings,
  className = '',
  onNodeClick,
}: GraphProps) {
  const graphRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef(settings);
  const dataRef = useRef(data);
  const onNodeClickRef = useRef(onNodeClick);
  const updateSettingsRef = useRef<
    ((settings: Partial<D3Config>, data: GraphData) => void) | undefined
  >(undefined);
  settingsRef.current = settings;
  dataRef.current = data;
  onNodeClickRef.current = onNodeClick;
  const [is3D, setIs3D] = useState(false);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;

    const controller = new AbortController();
    renderGraph(
      graph,
      currentSlug,
      dataRef.current,
      {
        is3D,
        signal: controller.signal,
        onNodeClick: (nodeId, nodeType) => onNodeClickRef.current?.(nodeId, nodeType),
      },
      settingsRef.current
    )
      .then((update) => {
        if (controller.signal.aborted || !update) return;
        updateSettingsRef.current = update;
        update(settingsRef.current ?? {}, dataRef.current);
      })
      .catch((error) => {
        if (!controller.signal.aborted) console.error('Unable to render the graph', error);
      });
    return () => {
      updateSettingsRef.current = undefined;
      controller.abort();
    };
  }, [currentSlug, resolvedTheme, is3D]);

  useEffect(() => {
    updateSettingsRef.current?.(settings ?? {}, data);
  }, [settings, data]);

  return (
    <div className={`${styles.graph} ${className} size-full`}>
      <div className={styles.graphOuter}>
        <div ref={graphRef} className={styles.graphContainer} />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="bg-background/95 absolute right-4 bottom-4 shadow-sm"
          onClick={() => setIs3D((value) => !value)}
          aria-label={is3D ? 'Switch to 2D graph view' : 'Switch to 3D graph view'}
        >
          {is3D ? '2D' : '3D'}
        </Button>
      </div>
    </div>
  );
}
