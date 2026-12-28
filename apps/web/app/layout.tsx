import { getApiUrl } from '@lib/api-url';
import QueryClientProvider from '@notopia-uit/ui/components/client-query-provider';
import { ThemeProvider } from '@notopia-uit/ui/components/theme-provider';
import { ApiProvider } from '@notopia-uit/ui/components/token-provider';

import './globals.css';
import { cn } from '@notopia-uit/ui/lib/shadcn/utils';
import type { Metadata } from 'next';
import { Inter as FontSans } from 'next/font/google';
import localFont from 'next/font/local';
import { connection } from 'next/server';

import { EnvInit } from './env-init';

export const metadata: Metadata = {
  title: { default: 'Notopia', template: '%s | Notopia' },
  description: 'Connect ideas and collaborate on your knowledge in Notopia.',
};

const fontSans = FontSans({
  subsets: ['latin'],
  variable: '--font-sans',
});

const fontHeading = localFont({
  src: '../assets/fonts/CalSans-SemiBold.woff2',
  variable: '--font-heading',
});

interface RootLayoutProps {
  children: React.ReactNode;
}

export default async function RootLayout({ children }: RootLayoutProps) {
  await connection();
  const betterAuthUrl = process.env.BETTER_AUTH_URL;
  if (!betterAuthUrl) {
    throw new Error('BETTER_AUTH_URL is not set');
  }
  return (
    <>
      <html lang="en" suppressHydrationWarning>
        <head />
        <body
          className={cn(
            'min-h-screen bg-background font-sans antialiased',
            fontSans.variable,
            fontHeading.variable
          )}
        >
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
            scriptProps={{ type: 'application/json' }}
          >
            <QueryClientProvider>
              <ApiProvider apiUrl={getApiUrl()}>
                <EnvInit betterAuthUrl={betterAuthUrl}>{children}</EnvInit>
              </ApiProvider>
            </QueryClientProvider>
          </ThemeProvider>
        </body>
      </html>
    </>
  );
}
