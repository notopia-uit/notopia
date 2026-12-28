'use client';

import { LogOut } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useLogout } from '../hooks/use-logout';
import { getAuthClient } from '../lib/auth-client';
import { blogHref, docsHref, sourceHref } from '../lib/landing-links';
import { Icons } from './icons';
import { Button } from './shadcn/button';
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from './shadcn/navigation-menu';

const menuItems = [
  {
    title: 'Features',
    links: [
      { label: 'Feature overview', href: '/#features' },
      { label: 'Real-time collaboration', href: `${docsHref}services/document/` },
    ],
  },
  { title: 'Pricing', href: '/pricing' },
  {
    title: 'Resources',
    links: [
      { label: 'Docs', href: docsHref },
      { label: 'Blog', href: blogHref },
      { label: 'Source', href: sourceHref },
    ],
  },
] as const;

export default function LandingNavigationBar() {
  const pathname = usePathname();
  const { data: session } = getAuthClient().useSession();
  const { logOut, isLoggingOut } = useLogout();

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:gap-6">
      <Link href="/" className="flex shrink-0 items-center gap-2">
        <span className="text-foreground text-xl font-semibold tracking-tight">Notopia</span>
      </Link>

      <div className="order-last flex basis-full justify-center sm:order-0 sm:flex-1">
        <NavigationMenu>
          <NavigationMenuList className="gap-1">
            {menuItems.map(({ title, ...item }) => (
              <NavigationMenuItem key={title}>
                {'href' in item ? (
                  <NavigationMenuLink
                    asChild
                    active={pathname === item.href}
                    className="font-medium sm:px-4"
                  >
                    <Link href={item.href}>{title}</Link>
                  </NavigationMenuLink>
                ) : (
                  <>
                    <NavigationMenuTrigger className="text-foreground hover:bg-muted h-auto rounded-lg bg-transparent p-2 text-sm font-medium sm:px-4">
                      {title}
                    </NavigationMenuTrigger>
                    <NavigationMenuContent className="w-56 md:w-56">
                      {item.links.map(({ label, href }) => (
                        <NavigationMenuLink key={href} href={href}>
                          {label}
                        </NavigationMenuLink>
                      ))}
                    </NavigationMenuContent>
                  </>
                )}
              </NavigationMenuItem>
            ))}
          </NavigationMenuList>
        </NavigationMenu>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button asChild variant="outline" size="icon" className="rounded-lg">
          <a href={sourceHref} aria-label="GitHub">
            <Icons.Github className="size-4" aria-hidden="true" />
          </a>
        </Button>
        {(session || isLoggingOut) && (
          <Button
            type="button"
            variant="outline"
            disabled={isLoggingOut}
            onClick={() => void logOut()}
          >
            <LogOut aria-hidden="true" />
            {isLoggingOut ? 'Logging out…' : 'Log out'}
          </Button>
        )}
      </div>
    </div>
  );
}
