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
  const [is3D, setIs3D] = useState(false);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;

    const controller = new AbortController();
    renderGraph(
      graph,
      currentSlug,
      data,
      { is3D, signal: controller.signal, onNodeClick },
      settings
    ).catch((error) => {
      if (!controller.signal.aborted) console.error('Unable to render the graph', error);
    });
    return () => controller.abort();
  }, [data, currentSlug, settings, onNodeClick, resolvedTheme, is3D]);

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
