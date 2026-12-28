import { describe, expect, it } from 'vitest';

import { createOrbitProjection } from '../graph-view/graph-orbit';

describe('graph orbit projection', () => {
  it('makes nearer nodes larger without moving the center of the orbit', () => {
    const project = createOrbitProjection(0, 0, 400);

    expect(project(0, 0, 0)).toEqual({ x: 0, y: 0, depth: 0, perspective: 1 });
    expect(project(20, 0, 100).perspective).toBeGreaterThan(1);
    expect(project(20, 0, -100).perspective).toBeLessThan(1);
  });

  it('rotates depth into screen space and clamps the near plane', () => {
    const rotated = createOrbitProjection(Math.PI / 2, 0, 400);

    expect(rotated(0, 0, 100).x).toBeCloseTo(-100);
    expect(createOrbitProjection(0, 0, 400)(0, 0, 600).perspective).toBeCloseTo(1 / 0.45);
  });
});
