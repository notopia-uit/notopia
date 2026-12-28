export interface D3Config {
  drag: boolean;
  zoom: boolean;
  depth: number;
  scale: number;
  repelForce: number;
  centerForce: number;
  linkDistance: number;
  fontSize: number;
  opacityScale: number;
  removeTags: string[];
  showTags: boolean;
  focusOnHover?: boolean;
  enableRadial?: boolean;
}

export const UNLIMITED_GRAPH_DEPTH = -1;

export const defaultGraphSettings: Required<D3Config> = {
  drag: true,
  zoom: true,
  depth: 1,
  scale: 1.1,
  repelForce: 0.5,
  centerForce: 0.3,
  linkDistance: 30,
  fontSize: 0.6,
  opacityScale: 1,
  showTags: true,
  removeTags: [],
  focusOnHover: false,
  enableRadial: false,
};

export const defaultWorkspaceGraphSettings: D3Config = {
  ...defaultGraphSettings,
  depth: UNLIMITED_GRAPH_DEPTH,
  scale: 0.9,
  centerForce: 0.2,
  focusOnHover: true,
  enableRadial: true,
};

export const defaultNoteGraphSettings: D3Config = {
  ...defaultWorkspaceGraphSettings,
  depth: 2,
};
