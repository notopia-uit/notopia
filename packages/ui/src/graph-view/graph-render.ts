import { Group as TweenGroup, Tween as Tweened } from '@tweenjs/tween.js';
import {
  SimulationNodeDatum,
  SimulationLinkDatum,
  forceSimulation,
  forceManyBody,
  forceCenter,
  forceLink,
  forceCollide,
  forceRadial,
  zoomIdentity,
  select,
  drag,
  zoom,
} from 'd3';
import { Text, Graphics, Application, Container, Circle } from 'pixi.js';

import type { GraphData } from './graph';
import { createGraphOrbit, nodeSeed } from './graph-orbit';
import { defaultGraphSettings, type D3Config } from './graph-settings';

type GraphicsInfo = {
  color: string;
  gfx: Graphics;
  alpha: number;
  active: boolean;
};

type NodeData = {
  id: string;
  name: string;
  type: 'note' | 'tag';
  weight?: number;
  z?: number;
} & SimulationNodeDatum;

type LinkData = {
  source: NodeData;
  target: NodeData;
} & SimulationLinkDatum<NodeData>;

type LinkRenderData = GraphicsInfo & {
  simulationData: LinkData;
};

type NodeRenderData = GraphicsInfo & {
  simulationData: NodeData;
  label: Text;
};

type TweenNode = {
  update: (time: number) => void;
  stop: () => void;
};

const localStorageKey = 'graph-visited';

function getVisited(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  return new Set(JSON.parse(localStorage.getItem(localStorageKey) ?? '[]'));
}

function addToVisited(slug: string) {
  if (typeof window === 'undefined') return;
  const visited = getVisited();
  visited.add(slug);
  localStorage.setItem(localStorageKey, JSON.stringify([...visited]));
}

export async function renderGraph(
  graph: HTMLElement,
  currentSlug: string,
  graphData: GraphData,
  {
    is3D,
    signal,
    onNodeClick,
  }: {
    is3D: boolean;
    signal: AbortSignal;
    onNodeClick?: (nodeId: string, nodeType: 'note' | 'tag') => void;
  },
  config: Partial<D3Config> = {}
) {
  // Wait one frame so next-themes has applied the theme class to <html>
  // This ensures CSS custom properties reflect the current theme
  await new Promise((resolve) => requestAnimationFrame(resolve));
  if (signal.aborted) return;
  const spatialForces = is3D ? await import('d3-force-3d') : undefined;
  if (signal.aborted) return;
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

  let {
    drag: enableDrag = defaultGraphSettings.drag,
    zoom: enableZoom = defaultGraphSettings.zoom,
    depth = defaultGraphSettings.depth,
    scale = defaultGraphSettings.scale,
    repelForce = defaultGraphSettings.repelForce,
    centerForce = defaultGraphSettings.centerForce,
    linkDistance = defaultGraphSettings.linkDistance,
    fontSize = defaultGraphSettings.fontSize,
    opacityScale = defaultGraphSettings.opacityScale,
    removeTags = defaultGraphSettings.removeTags,
    showTags = defaultGraphSettings.showTags,
    focusOnHover = defaultGraphSettings.focusOnHover,
    enableRadial = defaultGraphSettings.enableRadial,
  } = config;

  const isTagNode = (node: NodeData) => node.type === 'tag';
  const nodeCache = new Map<string, NodeData>();
  let nodes = new Map<string, NodeData>();
  let neighbors = new Map<string, Set<string>>();
  const degree = new Map<string, number>();
  const tweens = new Map<string, TweenNode>();
  let processedGraphData: { nodes: NodeData[]; links: LinkData[] } = { nodes: [], links: [] };

  function prepareGraph(data: GraphData) {
    const filteredNodes = data.nodes.filter((node: NodeData) => {
      const isTag = isTagNode(node);

      // Filter by showTags setting
      if (isTag && !showTags) {
        return false;
      }

      // Filter by removeTags list
      if (removeTags.length > 0 && isTag) {
        // Extract tag name from node id or use node name
        const tagName = node.id.replace('#', '').split('-')[0] || node.name.toLowerCase();
        if (removeTags.includes(tagName)) {
          return false;
        }
      }

      return true;
    });

    // Create node map for quick lookup
    const nodeMap = new Map(filteredNodes.map((node) => [node.id, node]));

    // Filter links to only include valid nodes
    const validLinks = data.links.filter(
      (link) => nodeMap.has(link.source) && nodeMap.has(link.target)
    );

    neighbors = new Map(filteredNodes.map((node) => [node.id, new Set<string>()]));
    for (const { source, target } of validLinks) {
      neighbors.get(source)?.add(target);
      neighbors.get(target)?.add(source);
    }

    const startNode = nodeMap.get(currentSlug) ?? filteredNodes[0];
    const neighbourhood = new Set<string>(depth < 0 ? nodeMap.keys() : []);
    if (depth >= 0 && startNode) {
      const queue = [{ id: startNode.id, distance: 0 }];
      neighbourhood.add(startNode.id);
      for (const { id, distance } of queue) {
        if (distance >= depth) break;
        for (const neighbor of neighbors.get(id) ?? []) {
          if (neighbourhood.has(neighbor)) continue;
          neighbourhood.add(neighbor);
          queue.push({ id: neighbor, distance: distance + 1 });
        }
      }
    }

    nodes = new Map<string, NodeData>();
    for (const id of neighbourhood) {
      const node = nodeMap.get(id);
      if (node) {
        const cached = nodeCache.get(id);
        const current = cached ? Object.assign(cached, node) : { ...node };
        nodeCache.set(id, current);
        nodes.set(id, current);
      }
    }

    processedGraphData = {
      nodes: [...nodes.values()],
      links: validLinks
        .filter(({ source, target }) => nodes.has(source) && nodes.has(target))
        .map(({ source, target }) => ({
          source: nodes.get(source)!,
          target: nodes.get(target)!,
        })),
    };

    degree.clear();
    for (const { source, target } of processedGraphData.links) {
      degree.set(source.id, (degree.get(source.id) ?? 0) + 1);
      if (target !== source) degree.set(target.id, (degree.get(target.id) ?? 0) + 1);
    }
  }

  prepareGraph(graphData);
  let width = graph.offsetWidth;
  let height = Math.max(graph.offsetHeight, 250);

  const radius = (Math.min(width, height) / 2) * 0.8;
  const simulation = spatialForces
    ? spatialForces
        .forceSimulation(processedGraphData.nodes, 3)
        .force('charge', spatialForces.forceManyBody().strength(-100 * repelForce))
        .force('center', spatialForces.forceCenter().strength(centerForce))
        .force('link', spatialForces.forceLink(processedGraphData.links).distance(linkDistance))
        .force('collide', spatialForces.forceCollide(nodeRadius).iterations(3))
        .force('radial', enableRadial ? spatialForces.forceRadial(radius).strength(0.2) : null)
    : forceSimulation(processedGraphData.nodes)
        .force('charge', forceManyBody().strength(-100 * repelForce))
        .force('center', forceCenter().strength(centerForce))
        .force('link', forceLink(processedGraphData.links).distance(linkDistance))
        .force('collide', forceCollide(nodeRadius).iterations(3))
        .force('radial', enableRadial ? forceRadial(radius).strength(0.2) : null);

  // Get CSS variables and convert them to safe hex colors for Pixi.js
  const cssVars = [
    '--primary',
    '--chart-1',
    '--chart-2',
    '--chart-3',
    '--chart-4',
    '--chart-5',
    '--muted',
    '--muted-foreground',
    '--background',
    '--border',
    '--foreground',
  ] as const;

  const getDefaultColor = (varName: string): string => '#000000';

  const convertColorToHex = (colorValue: string): string => {
    if (colorValue.startsWith('#')) return colorValue;
    if (!colorValue.trim()) return '#000000';

    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '#000000';

      // Fill white background first for correct alpha blending
      // (avoids transparent canvas tinting semi-transparent colors)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 1, 1);

      ctx.fillStyle = colorValue;
      ctx.fillRect(0, 0, 1, 1);

      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
    } catch {
      return '#000000';
    }
  };

  const computedStyleMap = cssVars.reduce(
    (acc, key) => {
      const value = getComputedStyle(document.documentElement).getPropertyValue(key).trim();
      const colorValue = value || getDefaultColor(key);
      // Convert all colors to hex format safe for Pixi.js
      acc[key] = convertColorToHex(colorValue);
      return acc;
    },
    {} as Record<(typeof cssVars)[number], string>
  );

  const palette = [
    computedStyleMap['--chart-1'],
    computedStyleMap['--chart-2'],
    computedStyleMap['--chart-3'],
    computedStyleMap['--chart-4'],
    computedStyleMap['--chart-5'],
  ];

  const color = (d: NodeData) => {
    const isCurrent = d.id === currentSlug;

    // If this is the current node, highlight it
    if (isCurrent) {
      return computedStyleMap['--primary'];
    }

    if (is3D) {
      const tag = isTagNode(d)
        ? d.id
        : [...(neighbors.get(d.id) ?? [])].find((id) => nodes.get(id)?.type === 'tag');
      if (tag) return palette[nodeSeed(tag) % palette.length];
    }

    // All tags get the same tag color
    if (d.type === 'tag') {
      return computedStyleMap['--chart-2'];
    }

    // All notes get the same note color
    return computedStyleMap['--muted-foreground'];
  };

  function nodeRadius(d: NodeData) {
    return 2 + Math.sqrt(degree.get(d.id) ?? 0);
  }

  let hoveredNodeId: string | null = null;
  let hoveredNeighbours: Set<string> = new Set();
  const linkRenderData: LinkRenderData[] = [];
  const nodeRenderData: NodeRenderData[] = [];

  function updateHoverInfo(newHoveredId: string | null) {
    hoveredNodeId = newHoveredId;

    if (newHoveredId === null) {
      hoveredNeighbours = new Set();
      for (const n of nodeRenderData) {
        n.active = false;
      }
      for (const l of linkRenderData) {
        l.active = false;
      }
    } else {
      hoveredNeighbours = new Set();
      for (const l of linkRenderData) {
        const linkData = l.simulationData;
        if (linkData.source.id === newHoveredId || linkData.target.id === newHoveredId) {
          hoveredNeighbours.add(linkData.source.id);
          hoveredNeighbours.add(linkData.target.id);
        }
        l.active = linkData.source.id === newHoveredId || linkData.target.id === newHoveredId;
      }
      for (const n of nodeRenderData) {
        n.active = hoveredNeighbours.has(n.simulationData.id);
      }
    }
  }

  let dragStartTime = 0;
  let dragging = false;

  function renderLinks() {
    tweens.get('link')?.stop();
    const tweenGroup = new TweenGroup();

    for (const l of linkRenderData) {
      let alpha = is3D ? 0.3 : 1;
      if (hoveredNodeId) {
        alpha = l.active ? 1 : 0.2;
      }
      l.color = l.active ? computedStyleMap['--muted-foreground'] : computedStyleMap['--border'];
      tweenGroup.add(
        new Tweened<LinkRenderData>(l).to({ alpha }, motionPreference.matches ? 0 : 200)
      );
    }

    tweenGroup.getAll().forEach((tw) => tw.start());
    tweens.set('link', {
      update: tweenGroup.update.bind(tweenGroup),
      stop() {
        tweenGroup.getAll().forEach((tw) => tw.stop());
      },
    });
  }

  function renderLabels() {
    tweens.get('label')?.stop();
    const tweenGroup = new TweenGroup();

    const defaultScale = 1 / scale;
    const activeScale = defaultScale * 1.1;

    for (const n of nodeRenderData) {
      const nodeId = n.simulationData.id;

      if (hoveredNodeId === nodeId) {
        tweenGroup.add(
          new Tweened<Text>(n.label).to(
            {
              alpha: 1,
              scale: { x: activeScale, y: activeScale },
            },
            motionPreference.matches ? 0 : 100
          )
        );
      } else {
        tweenGroup.add(
          new Tweened<Text>(n.label).to(
            {
              alpha: n.label.alpha,
              scale: { x: defaultScale, y: defaultScale },
            },
            motionPreference.matches ? 0 : 100
          )
        );
      }
    }

    tweenGroup.getAll().forEach((tw) => tw.start());
    tweens.set('label', {
      update: tweenGroup.update.bind(tweenGroup),
      stop() {
        tweenGroup.getAll().forEach((tw) => tw.stop());
      },
    });
  }

  function renderNodes() {
    tweens.get('hover')?.stop();
    const tweenGroup = new TweenGroup();

    for (const n of nodeRenderData) {
      let alpha = 1;
      if (hoveredNodeId !== null && focusOnHover) {
        alpha = n.active ? 1 : 0.2;
      }
      tweenGroup.add(
        new Tweened<Graphics>(n.gfx, tweenGroup).to({ alpha }, motionPreference.matches ? 0 : 200)
      );
    }

    tweenGroup.getAll().forEach((tw) => tw.start());
    tweens.set('hover', {
      update: tweenGroup.update.bind(tweenGroup),
      stop() {
        tweenGroup.getAll().forEach((tw) => tw.stop());
      },
    });
  }

  function renderPixiFromD3() {
    renderNodes();
    renderLinks();
    renderLabels();
  }

  tweens.forEach((tween) => tween.stop());
  tweens.clear();

  // Initialize Pixi.js
  const app = new Application();
  await app
    .init({
      width,
      height,
      antialias: true,
      autoStart: false,
      autoDensity: true,
      backgroundAlpha: 0,
      preference: 'webgl',
      resolution: window.devicePixelRatio,
      eventMode: 'static',
    })
    .catch((error) => {
      simulation.stop();
      throw error;
    });
  if (signal.aborted) {
    simulation.stop();
    app.destroy({ removeView: true }, { children: true });
    return;
  }
  graph.appendChild(app.canvas);

  const stage = app.stage;
  stage.interactive = false;
  const orbit = is3D
    ? createGraphOrbit(app.canvas, () => enableDrag, motionPreference, signal)
    : undefined;
  function updateInteraction() {
    app.canvas.style.touchAction = is3D && enableDrag ? 'none' : 'auto';
    app.canvas.style.cursor = is3D && enableDrag ? 'grab' : '';
    if (!is3D) return;
    app.canvas.tabIndex = enableDrag || enableZoom ? 0 : -1;
    const instructions = [
      enableDrag ? 'Drag or use arrow keys to rotate.' : '',
      enableZoom ? 'Scroll or use plus and minus to zoom.' : '',
    ];
    app.canvas.setAttribute('aria-label', ['3D graph.', ...instructions].filter(Boolean).join(' '));
  }
  updateInteraction();

  const labelsContainer = new Container<Text>({ zIndex: 3, isRenderGroup: true });
  const nodesContainer = new Container<Graphics>({ zIndex: 2, isRenderGroup: true });
  const linkContainer = new Container<Graphics>({ zIndex: 1, isRenderGroup: true });
  stage.addChild(nodesContainer, labelsContainer, linkContainer);
  const renderedNodes = new Map<string, NodeRenderData>();

  function buildScene() {
    tweens.forEach((tween) => tween.stop());
    tweens.clear();
    updateHoverInfo(null);
    for (const container of [nodesContainer, labelsContainer, linkContainer]) {
      for (const child of container.removeChildren()) child.destroy();
    }
    nodeRenderData.length = 0;
    linkRenderData.length = 0;
    renderedNodes.clear();

    for (const n of processedGraphData.nodes) {
      const nodeId = n.id;
      const isCurrent = nodeId === currentSlug;
      const baseLabelOpacity = is3D && isCurrent ? 1 : 0;

      const label = new Text({
        interactive: false,
        eventMode: 'none',
        text: n.name,
        alpha: baseLabelOpacity,
        anchor: { x: 0.5, y: 1.2 },
        style: {
          fontSize: fontSize * 15,
          fill: computedStyleMap['--foreground'],
          fontFamily: 'Inter, system-ui, sans-serif',
        },
        resolution: Math.min(window.devicePixelRatio * 2, 4),
      });
      label.scale.set(1 / scale);

      let oldLabelOpacity = baseLabelOpacity;
      const isTag = isTagNode(n);
      const nodeColor = color(n);
      const radius = nodeRadius(n) * (is3D ? (isCurrent ? 1.9 : 1.25) : 1);
      const gfx = new Graphics({
        interactive: true,
        label: nodeId,
        eventMode: 'static',
        hitArea: new Circle(0, 0, is3D ? Math.max(radius, 6) : radius),
        cursor: 'pointer',
      })
        .circle(0, 0, radius)
        .fill({ color: isTag && !is3D ? computedStyleMap['--muted'] : nodeColor })
        .on('pointerover', (e: any) => {
          updateHoverInfo(e.target.label);
          oldLabelOpacity = label.alpha;
          if (!dragging) {
            renderPixiFromD3();
          }
        })
        .on('pointerleave', () => {
          updateHoverInfo(null);
          label.alpha = oldLabelOpacity;
          if (!dragging) {
            renderPixiFromD3();
          }
        });

      if (isTag || (is3D && isCurrent)) {
        gfx.stroke({
          width: is3D ? 1.5 : 2,
          color: is3D ? computedStyleMap['--foreground'] : computedStyleMap['--chart-2'],
        });
      }
      if (is3D) {
        gfx
          .circle(-radius * 0.28, -radius * 0.28, radius * 0.34)
          .fill({ color: 0xffffff, alpha: 0.4 });
      }
      gfx.on('pointertap', () => {
        if ((!is3D && enableDrag) || (orbit && !orbit.canSelect())) return;
        if (n.type === 'note') onNodeClick?.(n.id, n.type);
        addToVisited(n.id);
      });

      nodesContainer.addChild(gfx);
      labelsContainer.addChild(label);

      const nodeRenderDatum: NodeRenderData = {
        simulationData: n,
        gfx,
        label,
        color: nodeColor,
        alpha: 1,
        active: false,
      };

      nodeRenderData.push(nodeRenderDatum);
      renderedNodes.set(nodeId, nodeRenderDatum);
    }

    // Create links
    for (const l of processedGraphData.links) {
      const gfx = new Graphics({ interactive: false, eventMode: 'none' });
      linkContainer.addChild(gfx);

      const linkRenderDatum: LinkRenderData = {
        simulationData: l,
        gfx,
        color: computedStyleMap['--border'],
        alpha: is3D ? 0.3 : 1,
        active: false,
      };

      linkRenderData.push(linkRenderDatum);
    }
  }

  buildScene();

  let currentTransform = zoomIdentity;

  // Handle drag
  if (!is3D) {
    select<HTMLCanvasElement, NodeData | undefined>(app.canvas).call(
      drag<HTMLCanvasElement, NodeData | undefined>()
        .filter((event) => enableDrag && !event.ctrlKey && !event.button)
        .container(() => app.canvas)
        .subject(() => processedGraphData.nodes.find((n) => n.id === hoveredNodeId))
        .on('start', function dragstarted(event: any) {
          if (!event.active) simulation.alphaTarget(1).restart();
          event.subject.fx = event.subject.x;
          event.subject.fy = event.subject.y;
          event.subject.__initialDragPos = {
            x: event.subject.x,
            y: event.subject.y,
            fx: event.subject.fx,
            fy: event.subject.fy,
          };
          dragStartTime = Date.now();
          dragging = true;
        })
        .on('drag', function dragged(event: any) {
          const initPos = event.subject.__initialDragPos;
          event.subject.fx = initPos.x + (event.x - initPos.x) / currentTransform.k;
          event.subject.fy = initPos.y + (event.y - initPos.y) / currentTransform.k;
        })
        .on('end', function dragended(event: any) {
          if (!event.active) simulation.alphaTarget(0);
          event.subject.fx = null;
          event.subject.fy = null;
          dragging = false;

          if (Date.now() - dragStartTime < 500) {
            const node = processedGraphData.nodes.find(
              (n) => n.id === event.subject.id
            ) as NodeData;
            // Handle node click - only trigger for notes, not tags
            if (node && node.type === 'note' && onNodeClick) {
              onNodeClick(node.id, node.type);
            }
            addToVisited(node.id);
            console.log('Node clicked:', node.id);
          }
        })
    );
  }

  // Handle zoom
  {
    const canvas = select<HTMLCanvasElement, NodeData>(app.canvas);
    const graphZoom = zoom<HTMLCanvasElement, NodeData>()
      .extent([
        [0, 0],
        [width, height],
      ])
      .scaleExtent([0.25, 4])
      .filter(
        (event) =>
          enableZoom &&
          (is3D
            ? event.type === 'wheel'
            : (!event.ctrlKey || event.type === 'wheel') && !event.button)
      )
      .on('zoom', ({ transform }: any) => {
        currentTransform = transform;
        stage.scale.set(transform.k, transform.k);
        if (is3D) {
          stage.position.set((width * (1 - transform.k)) / 2, (height * (1 - transform.k)) / 2);
        } else {
          stage.position.set(transform.x, transform.y);
        }

        const scaleValue = transform.k * opacityScale;
        const scaleOpacity = Math.max((scaleValue - 1) / 3.75, 0);
        for (const node of nodeRenderData) {
          if (!node.active) {
            node.label.alpha = is3D && node.simulationData.id === currentSlug ? 1 : scaleOpacity;
          }
        }
      });
    if (is3D) {
      app.canvas.addEventListener(
        'keydown',
        (event) => {
          if (!enableZoom || !['+', '=', '-'].includes(event.key)) return;
          event.preventDefault();
          graphZoom.scaleBy(canvas, event.key === '-' ? 0.8 : 1.25);
        },
        { signal }
      );
    }
    canvas.call(graphZoom);
  }

  const resizeObserver = new ResizeObserver(() => {
    width = graph.offsetWidth;
    height = Math.max(graph.offsetHeight, 250);
    app.renderer.resize(width, height);
    if (is3D) {
      stage.position.set(
        (width * (1 - currentTransform.k)) / 2,
        (height * (1 - currentTransform.k)) / 2
      );
    }
  });
  resizeObserver.observe(graph);
  let frame: number;
  const frameCenter = { x: 0, y: 0, z: 0 };
  let frameFit: number | undefined;
  function animate(time: number) {
    const size = Math.min(width, height);
    const project = orbit?.projection(time, size * 1.35);
    let fit = 1;
    if (project && nodeRenderData.length > 0) {
      let centerX = 0;
      let centerY = 0;
      let centerZ = 0;
      for (const {
        simulationData: { x = 0, y = 0, z = 0 },
      } of nodeRenderData) {
        centerX += x;
        centerY += y;
        centerZ += z;
      }
      const count = nodeRenderData.length;
      const amount = frameFit === undefined || motionPreference.matches ? 1 : 0.12;
      centerX /= count;
      centerY /= count;
      centerZ /= count;
      frameCenter.x += (centerX - frameCenter.x) * amount;
      frameCenter.y += (centerY - frameCenter.y) * amount;
      frameCenter.z += (centerZ - frameCenter.z) * amount;

      let sceneRadius = 0;
      for (const {
        simulationData: { x = 0, y = 0, z = 0 },
      } of nodeRenderData) {
        sceneRadius = Math.max(
          sceneRadius,
          Math.hypot(x - frameCenter.x, y - frameCenter.y, z - frameCenter.z)
        );
      }
      // Fit the rotation's full radius so nodes stay in view from any angle.
      const targetFit = sceneRadius > 0 ? Math.min(1, (size * 0.39) / sceneRadius) : 1;
      const previousFit = frameFit ?? targetFit;
      frameFit = Math.min(targetFit, previousFit + (targetFit - previousFit) * amount);
      fit = frameFit;
    }

    for (const n of nodeRenderData) {
      const { x = 0, y = 0, z = 0 } = n.simulationData;
      if (project) {
        const point = project(
          (x - frameCenter.x) * fit,
          (y - frameCenter.y) * fit,
          (z - frameCenter.z) * fit
        );
        n.gfx.position.set(point.x + width / 2, point.y + height / 2);
        n.gfx.scale.set(point.perspective);
        n.gfx.zIndex = point.depth;
      } else {
        n.gfx.position.set(x + width / 2, y + height / 2);
      }
      n.label.position.copyFrom(n.gfx.position);
    }

    for (const l of linkRenderData) {
      const linkData = l.simulationData;
      const source = renderedNodes.get(linkData.source.id)!.gfx;
      const target = renderedNodes.get(linkData.target.id)!.gfx;
      l.gfx.clear();
      l.gfx.moveTo(source.x, source.y);
      l.gfx.lineTo(target.x, target.y).stroke({ alpha: l.alpha, width: 1, color: l.color });
    }

    tweens.forEach((t) => t.update(time));
    app.renderer.render(stage);
    frame = requestAnimationFrame(animate);
  }

  frame = requestAnimationFrame(animate);
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      simulation.stop();
      tweens.forEach((tween) => tween.stop());
      select(app.canvas).on('.drag', null).on('.zoom', null);
      app.destroy({ removeView: true }, { children: true });
    },
    { once: true }
  );

  return (next: Partial<D3Config>, nextData: GraphData) => {
    const previous = {
      repelForce,
      centerForce,
      linkDistance,
      enableRadial,
      depth,
      showTags,
      removeTags,
    };
    ({
      drag: enableDrag = defaultGraphSettings.drag,
      zoom: enableZoom = defaultGraphSettings.zoom,
      depth = defaultGraphSettings.depth,
      showTags = defaultGraphSettings.showTags,
      removeTags = defaultGraphSettings.removeTags,
      scale = defaultGraphSettings.scale,
      repelForce = defaultGraphSettings.repelForce,
      centerForce = defaultGraphSettings.centerForce,
      linkDistance = defaultGraphSettings.linkDistance,
      fontSize = defaultGraphSettings.fontSize,
      opacityScale = defaultGraphSettings.opacityScale,
      focusOnHover = defaultGraphSettings.focusOnHover,
      enableRadial = defaultGraphSettings.enableRadial,
    } = next);
    updateInteraction();

    const topologyChanged =
      graphData !== nextData ||
      depth !== previous.depth ||
      showTags !== previous.showTags ||
      JSON.stringify(removeTags) !== JSON.stringify(previous.removeTags);
    if (topologyChanged) {
      graphData = nextData;
      prepareGraph(nextData);
      simulation.force('link', null);
      simulation.nodes(processedGraphData.nodes);
      buildScene();
    }

    for (const node of nodeRenderData) {
      node.label.style.fontSize = fontSize * 15;
      if (!node.active) {
        node.label.alpha =
          is3D && node.simulationData.id === currentSlug
            ? 1
            : Math.max((currentTransform.k * opacityScale - 1) / 3.75, 0);
      }
    }
    renderPixiFromD3();

    if (
      previous.repelForce !== repelForce ||
      previous.centerForce !== centerForce ||
      previous.linkDistance !== linkDistance ||
      previous.enableRadial !== enableRadial ||
      topologyChanged
    ) {
      if (spatialForces) {
        simulation.force('charge', spatialForces.forceManyBody().strength(-100 * repelForce));
        simulation.force('center', spatialForces.forceCenter().strength(centerForce));
        simulation.force(
          'link',
          spatialForces.forceLink(processedGraphData.links).distance(linkDistance)
        );
        simulation.force(
          'radial',
          enableRadial ? spatialForces.forceRadial(radius).strength(0.2) : null
        );
      } else {
        simulation.force('charge', forceManyBody().strength(-100 * repelForce));
        simulation.force('center', forceCenter().strength(centerForce));
        simulation.force('link', forceLink(processedGraphData.links).distance(linkDistance));
        simulation.force('radial', enableRadial ? forceRadial(radius).strength(0.2) : null);
      }
      simulation.alpha(1).restart();
    }
  };
}
