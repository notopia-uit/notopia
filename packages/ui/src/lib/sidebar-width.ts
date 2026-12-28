export const SIDEBAR_STATE_COOKIE = 'sidebar_state';
export const SIDEBAR_WIDTH_COOKIE = 'sidebar_width';
export const SIDEBAR_WIDTH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
export const SIDEBAR_MIN_WIDTH_PX = 192; // 12rem
export const SIDEBAR_MAX_WIDTH_PX = 320; // 20rem
export const SIDEBAR_DEFAULT_WIDTH_PX = 256; // 16rem
export const SIDEBAR_WIDTH_STEP_PX = 16;

export function clampSidebarWidth(px: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH_PX, Math.max(SIDEBAR_MIN_WIDTH_PX, Math.round(px)));
}

export function parseSidebarWidthCookie(value: string | undefined | null): number | null {
  if (!value) return null;
  const px = Number.parseInt(value, 10);
  if (!Number.isFinite(px) || px <= 0) return null;
  return clampSidebarWidth(px);
}
