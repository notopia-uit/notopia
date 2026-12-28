export interface SidebarVisibilityState {
  state: 'expanded' | 'collapsed';
  isMobile: boolean;
  openMobile: boolean;
}

// Desktop uses the toggle icon at the top of the sidebar (expanded) and the
// icon in the collapsed strip; only the closed mobile drawer needs the
// floating reopen button.
export function isSidebarReopenVisible(sidebar: SidebarVisibilityState): boolean {
  return sidebar.isMobile && !sidebar.openMobile;
}
