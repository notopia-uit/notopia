import type { AssistantNavigationGuard } from '@notopia-uit/ui/components/assistant-sessions-view';

const positionKey = 'notopiaAssistantPosition';

export function guardAssistantBrowserNavigation(
  browser: Window,
  guard: () => AssistantNavigationGuard | null,
  navigate: (href: string) => void
) {
  const history = browser.history;
  const push = history.pushState.bind(history);
  const replace = history.replaceState.bind(history);
  let position: number = history.state?.[positionKey] ?? 0;
  let restoring = false;
  let approved = false;
  let traversal = 0;
  replace.call(history, { ...history.state, [positionKey]: position }, '', browser.location.href);
  const guardedPush: History['pushState'] = function (data, unused, url) {
    push.call(history, { ...data, [positionKey]: ++position }, unused, url);
  };
  const guardedReplace: History['replaceState'] = function (data, unused, url) {
    replace.call(history, { ...data, [positionKey]: position }, unused, url);
  };
  history.pushState = guardedPush;
  history.replaceState = guardedReplace;

  const popstate = (event: PopStateEvent) => {
    if (restoring) {
      event.stopImmediatePropagation();
      restoring = false;
      const action = () => {
        approved = true;
        history.go(traversal);
      };
      const current = guard();
      if (current) current.leave(action);
      else action();
      return;
    }
    const target: number = event.state?.[positionKey] ?? position - 1;
    const current = guard();
    if (!approved && current?.isBlocked() && target !== position) {
      event.stopImmediatePropagation();
      traversal = target - position;
      restoring = true;
      history.go(-traversal);
      return;
    }
    approved = false;
    position = target;
  };
  const click = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const anchor =
      event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self'))
      return;
    const target = new URL(anchor.href, browser.location.href);
    if (target.origin !== browser.location.origin || target.href === browser.location.href) return;
    const current = guard();
    if (!current?.isBlocked()) return;
    event.preventDefault();
    event.stopPropagation();
    current.leave(() => navigate(`${target.pathname}${target.search}${target.hash}`));
  };
  const beforeunload = (event: BeforeUnloadEvent) => {
    if (!guard()?.isBlocked()) return;
    event.preventDefault();
  };
  browser.addEventListener('popstate', popstate, true);
  browser.document.addEventListener('click', click, true);
  browser.addEventListener('beforeunload', beforeunload);
  return () => {
    browser.removeEventListener('popstate', popstate, true);
    browser.document.removeEventListener('click', click, true);
    browser.removeEventListener('beforeunload', beforeunload);
    if (history.pushState === guardedPush) history.pushState = push;
    if (history.replaceState === guardedReplace) history.replaceState = replace;
  };
}
