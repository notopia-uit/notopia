'use client';

import { useListPlansQuery } from '@notopia-uit/api-gen';
import { LogOut } from 'lucide-react';
import Link from 'next/link';

import { useLogout } from '../hooks/use-logout';
import { getAuthClient } from '../lib/auth-client';
import { formatAllowance, formatMoney } from '../lib/billing';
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
  { title: 'Pricing' },
  {
    title: 'Resources',
    links: [
      { label: 'Docs', href: docsHref },
      { label: 'Blog', href: blogHref },
      { label: 'Source', href: sourceHref },
    ],
  },
];
const planTiers = ['free', 'plus', 'pro'];

function LandingPricing() {
  const plans = useListPlansQuery();

  return (
    <>
      {plans.data?.length ? (
        <ul className="divide-y px-2 text-sm">
          {plans.data
            .toSorted((a, b) => planTiers.indexOf(a.tier) - planTiers.indexOf(b.tier))
            .map((plan) => {
              const prices = plan.prices.filter((price) => price.active);
              return (
                <li key={plan.tier} className="py-2">
                  <p className="font-medium capitalize">{plan.tier}</p>
                  <p className="text-muted-foreground">
                    {formatAllowance(plan.limits.members, 'workspace members')}
                  </p>
                  {plan.tier === 'free' ? (
                    <p>No charge</p>
                  ) : prices.length ? (
                    prices.map((price) => (
                      <p key={price.id}>
                        {formatMoney(price.amount, price.currency)}{' '}
                        {price.interval === 'lifetime' ? 'one-time' : `/ ${price.interval}`}
                      </p>
                    ))
                  ) : (
                    <p>Currently unavailable</p>
                  )}
                </li>
              );
            })}
        </ul>
      ) : (
        <p role="status" className="text-muted-foreground px-2 py-2 text-sm">
          {plans.isPending ? 'Loading plans…' : 'Pricing is currently unavailable.'}
        </p>
      )}
      <NavigationMenuLink href={`${docsHref}services/billing/`}>Billing docs</NavigationMenuLink>
    </>
  );
}

export default function LandingNavigationBar() {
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
            {menuItems.map(({ title, links }) => (
              <NavigationMenuItem key={title}>
                <NavigationMenuTrigger className="text-foreground hover:bg-muted h-auto rounded-lg bg-transparent p-2 text-sm font-medium sm:px-4">
                  {title}
                </NavigationMenuTrigger>
                <NavigationMenuContent className="w-56 md:w-56">
                  {links ? (
                    links.map(({ label, href }) => (
                      <NavigationMenuLink key={href} href={href}>
                        {label}
                      </NavigationMenuLink>
                    ))
                  ) : (
                    <LandingPricing />
                  )}
                </NavigationMenuContent>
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
