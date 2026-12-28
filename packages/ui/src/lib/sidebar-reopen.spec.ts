import { describe, expect, it } from 'vitest';

import { isSidebarReopenVisible } from './sidebar-reopen';

describe('isSidebarReopenVisible', () => {
  it('desktop expanded sidebar needs no reopen button', () => {
    expect(isSidebarReopenVisible({ state: 'expanded', isMobile: false, openMobile: true })).toBe(
      false
    );
  });

  it('desktop collapsed sidebar uses the in-strip icon instead', () => {
    expect(isSidebarReopenVisible({ state: 'collapsed', isMobile: false, openMobile: true })).toBe(
      false
    );
  });

  it('mobile drawer open needs no reopen button', () => {
    expect(isSidebarReopenVisible({ state: 'expanded', isMobile: true, openMobile: true })).toBe(
      false
    );
  });

  it('mobile drawer closed shows the reopen button', () => {
    expect(isSidebarReopenVisible({ state: 'expanded', isMobile: true, openMobile: false })).toBe(
      true
    );
  });
});
