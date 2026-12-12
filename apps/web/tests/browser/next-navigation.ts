import { useSyncExternalStore } from 'react';

const routeEvent = 'fixture-route';
const router = { push: (href: string) => window.history.pushState(null, '', href) };
export const useRouter = () => router;
export function usePathname() {
  return useSyncExternalStore(
    (callback) => {
      window.addEventListener('popstate', callback);
      window.addEventListener(routeEvent, callback);
      return () => {
        window.removeEventListener('popstate', callback);
        window.removeEventListener(routeEvent, callback);
      };
    },
    () => window.location.pathname
  );
}

export function installFixtureRouter() {
  const push = window.history.pushState.bind(window.history);
  const replace = window.history.replaceState.bind(window.history);
  window.history.pushState = (...args) => {
    push(...args);
    window.dispatchEvent(new Event(routeEvent));
  };
  window.history.replaceState = (...args) => {
    replace(...args);
    window.dispatchEvent(new Event(routeEvent));
  };
  return () => {
    window.history.pushState = push;
    window.history.replaceState = replace;
  };
}
