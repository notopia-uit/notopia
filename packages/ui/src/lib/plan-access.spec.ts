import type { BillingEntitlements } from '@notopia-uit/api-gen';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { QueryErrorFallback } from '../hooks/query-error-fallback';
import { planInfo, planRestriction } from './plan-access';

const entitlements: BillingEntitlements = {
  workspaceId: 'workspace',
  plan: 'free',
  status: 'none',
  accessUntil: null,
  features: { auto_commit: false },
  limits: {
    members: 3n,
    note_graph_max_depth: 1n,
    trash_retention_days: 7n,
    revision_history_days: 7n,
  },
};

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
  it('explains silently applied limits and preserves manual commits and member reductions', () => {
    expect(planInfo(entitlements, 'members')).toContain('Removing members');
    expect(planInfo(entitlements, 'note-graph')).toContain('1 level');
    expect(planInfo(entitlements, 'auto-commit')).toContain('live edits still sync');
    expect(planInfo(entitlements, 'history')).toContain('7 days');
    expect(planInfo(entitlements, 'trash')).toContain('cannot restore');
  });
  it('does not invent missing limits and handles unlimited retention', () => {
    expect(planInfo({ ...entitlements, limits: {} }, 'members')).toBeNull();
    expect(
      planInfo({ ...entitlements, limits: { revision_history_days: -1n } }, 'history')
    ).toContain('unlimited');
  });
  it('does not show an auto-commit notice when the feature is enabled', () => {
    expect(
      planInfo({ ...entitlements, features: { auto_commit: true } }, 'auto-commit')
    ).toBeNull();
  });
});
