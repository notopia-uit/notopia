import { describe, expect, it } from 'vitest';

import { documentTitle } from '../lib/document-title';

describe('documentTitle', () => {
  it('includes the item and workspace names', () => {
    expect(documentTitle('My Note', 'Note', 'Research')).toBe('My Note — Research | Notopia');
  });

  it('uses a generic title when names are unavailable', () => {
    expect(documentTitle(undefined, 'Workspace assistant')).toBe('Workspace assistant | Notopia');
  });
});
