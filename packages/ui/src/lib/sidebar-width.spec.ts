import { describe, expect, it } from 'vitest';

import {
  SIDEBAR_MAX_WIDTH_PX,
  SIDEBAR_MIN_WIDTH_PX,
  clampSidebarWidth,
  parseSidebarWidthCookie,
} from './sidebar-width';

describe('clampSidebarWidth', () => {
  it('keeps in-range widths untouched', () => {
    expect(clampSidebarWidth(256)).toBe(256);
  });

  it('clamps below the minimum', () => {
    expect(clampSidebarWidth(80)).toBe(SIDEBAR_MIN_WIDTH_PX);
  });

  it('clamps above the maximum', () => {
    expect(clampSidebarWidth(900)).toBe(SIDEBAR_MAX_WIDTH_PX);
  });

  it('rounds fractional widths', () => {
    expect(clampSidebarWidth(255.6)).toBe(256);
  });
});

describe('parseSidebarWidthCookie', () => {
  it('parses a valid pixel value', () => {
    expect(parseSidebarWidthCookie('288')).toBe(288);
  });

  it('clamps out-of-range cookie values instead of trusting them', () => {
    expect(parseSidebarWidthCookie('5000')).toBe(SIDEBAR_MAX_WIDTH_PX);
    expect(parseSidebarWidthCookie('1')).toBe(SIDEBAR_MIN_WIDTH_PX);
  });

  it('returns null for missing or garbage values', () => {
    expect(parseSidebarWidthCookie(undefined)).toBeNull();
    expect(parseSidebarWidthCookie(null)).toBeNull();
    expect(parseSidebarWidthCookie('')).toBeNull();
    expect(parseSidebarWidthCookie('abc')).toBeNull();
    expect(parseSidebarWidthCookie('-5')).toBeNull();
  });
});
