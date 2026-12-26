'use client';

import { LogOut } from 'lucide-react';
import Link from 'next/link';

import { useLogout } from '../hooks/use-logout';
import { getAuthClient } from '../lib/auth-client';
import { Icons } from './icons';
import { Button } from './shadcn/button';
import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
} from './shadcn/navigation-menu';

const NAV_ITEMS = ['Features', 'Pricing', 'Resources'];

export default function LandingNavigationBar() {
  const { data: session } = getAuthClient().useSession();
  const { logOut, isLoggingOut } = useLogout();

  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:gap-6">
      <Link href="/" className="flex shrink-0 items-center gap-2">
        <span className="text-foreground text-xl font-semibold tracking-tight">Notopia</span>
      </Link>

      <div className="order-last flex basis-full justify-center sm:order-0 sm:flex-1">
        <NavigationMenu viewport={false}>
          <NavigationMenuList className="gap-1">
            {NAV_ITEMS.map((item) => (
              <NavigationMenuItem key={item}>
                <NavigationMenuTrigger className="text-foreground hover:bg-muted h-auto rounded-lg bg-transparent p-2  text-sm font-medium sm:px-4">
                  {item}
                </NavigationMenuTrigger>
              </NavigationMenuItem>
            ))}
          </NavigationMenuList>
        </NavigationMenu>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Button variant="outline" size="icon" className="rounded-lg" aria-label="GitHub">
          <Icons.Github className="size-4" />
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
