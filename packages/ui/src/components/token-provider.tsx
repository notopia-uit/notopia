'use client';

import { client } from '@notopia-uit/api-gen';
import { fetchAccessTokenClientSide } from '@notopia-uit/ui/lib/get-access-token-client-side';
import * as React from 'react';

import { AlertContainer } from './alert-container';
import { AlertProvider } from './alert-context';

export function ApiProvider({ children, apiUrl }: { children: React.ReactNode; apiUrl: string }) {
  client.setConfig({
    baseUrl: apiUrl,
    auth: fetchAccessTokenClientSide,
  });

  return (
    <AlertProvider>
      {children}
      <AlertContainer />
    </AlertProvider>
  );
}
