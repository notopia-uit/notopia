import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { QueryErrorFallback } from '../hooks/query-error-fallback';
import { planRestriction } from './plan-access';

describe('workspace plan guidance', () => {
  it('renders plan guidance instead of a generic graph error and retry', () => {
    const html = renderToStaticMarkup(
      createElement(QueryErrorFallback, {
        error: {
          code: 'featureNotInPlan',
          details: { key: 'workspace_graph', requiredPlan: 'plus' },
        },
        workspaceId: 'workspace-1',
        title: 'Failed to Load Graph',
        onRetry: () => {},
      })
    );
    expect(html).toContain('Workspace graph is not in your plan');
    expect(html).toContain('Explore workspace plans');
    expect(html).toContain('Members can compare plans and ask an owner');
    expect(html).not.toContain('Failed to Load Graph');
    expect(html).not.toContain('Try Again');
    const unknownWorkspace = renderToStaticMarkup(
      createElement(QueryErrorFallback, {
        error: { code: 'planLimitExceeded' },
      })
    );
    expect(unknownWorkspace).not.toContain('Explore workspace plans');
  });
  it('retains retry for real failures rather than advertising an upgrade', () => {
    const html = renderToStaticMarkup(
      createElement(QueryErrorFallback, {
        error: { code: 'billingServiceUnavailable', message: 'Billing unavailable' },
        workspaceId: 'workspace-1',
        onRetry: () => {},
      })
    );
    expect(html).toContain('Try Again');
    expect(html).not.toContain('Explore workspace plans');
  });
  it('recognizes plan errors without turning permission or service failures into upgrades', () => {
    expect(
      planRestriction({
        code: 'featureNotInPlan',
        details: { key: 'workspace_graph', requiredPlan: 'plus' },
      })
    ).toEqual({
      title: 'Workspace graph is not in your plan',
      message: expect.stringContaining('Plus'),
    });
    expect(
      planRestriction({
        code: 'planLimitExceeded',
        details: { key: 'members', current: 4, max: 3 },
      })?.message
    ).toContain('allows 3. Requested: 4.');
    for (const error of [
      { code: 'forbidden' },
      { code: 'billingServiceUnavailable' },
      new Error('Network error'),
      null,
    ]) {
      expect(planRestriction(error)).toBeNull();
    }
  });
});
