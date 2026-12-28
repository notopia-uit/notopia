'use client';

import { useTheme } from 'next-themes';
import { useEffect, useRef } from 'react';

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
  const cleanupRef = useRef<(() => void) | null>(null);
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (graphRef.current) {
      renderGraph(graphRef.current, currentSlug, data, settings, onNodeClick).then((cleanup) => {
        cleanupRef.current = cleanup;
      });
    }

    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
      }
    };
  }, [data, currentSlug, settings, onNodeClick, resolvedTheme]);

  return (
    <div className={`${styles.graph} ${className} size-full`}>
      <div className={styles.graphOuter}>
        <div ref={graphRef} className={styles.graphContainer} />
      </div>
    </div>
  );
}
