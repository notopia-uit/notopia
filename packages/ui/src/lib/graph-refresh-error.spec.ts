import { describe, expect, it } from 'vitest';

import { isTransientGraphError } from '../graph-view/graph-refresh-error';
import { UnauthorizedError } from './errors';

describe('isTransientGraphError', () => {
  it('rejects access, plan and unknown failures', () => {
    for (const error of [
      new UnauthorizedError(),
      { status: 403 },
      { code: 'forbidden' },
      { code: 'unauthorized' },
      { code: 'featureNotInPlan' },
      'Unauthorized',
      new Error('Unknown failure'),
    ]) {
      expect(isTransientGraphError(error)).toBe(false);
    }
  });

  it('allows network and temporary service failures', () => {
    for (const error of [
      new TypeError('Failed to fetch'),
      { status: 503 },
      { code: 'internal' },
      { code: 'billingServiceUnavailable' },
    ]) {
      expect(isTransientGraphError(error)).toBe(true);
    }
  });
});
